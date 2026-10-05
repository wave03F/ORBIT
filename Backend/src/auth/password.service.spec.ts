import { PasswordService } from './password.service';
import { RefreshTokenService } from './refresh-token.service';
import { AuditWriter } from '../audit/audit.writer';
import { ApplicationError } from '../common/errors/application-error';
import type { PasswordHasher } from './crypto/password-hasher.port';
import type { RequestContext } from '../common/contracts/request-context';
import type { PasswordChangeRequestDto } from './dto/password-change-request.dto';
import type { CommitPlan, Committed, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

/**
 * Deterministic unit specs for PasswordService.changePassword covering the
 * differ-from-current guard, the locked-row verification path (success, missing
 * user, wrong current password), and the ordered side effects: user update,
 * refresh-token revocation, and the sanitized audit append. All persistence is
 * mocked; no DB or network.
 */

function makeCtx(): RequestContext {
  return {
    requestId: 'req-1',
    receivedAt: new Date('2026-01-01T00:00:00.000Z'),
    method: 'POST',
    path: '/auth/password',
    sourceIp: '203.0.113.1',
    userAgent: 'jest',
    principal: null,
  };
}

interface TxMocks {
  tx: PrismaTransaction;
  queryRaw: jest.Mock;
  userUpdate: jest.Mock;
}

function makeTx(lockedRow: Array<{ password_hash: string }>): TxMocks {
  const queryRaw = jest.fn().mockResolvedValue(lockedRow);
  const userUpdate = jest.fn().mockResolvedValue({});
  const tx = {
    $queryRaw: queryRaw,
    user: { update: userUpdate },
  } as unknown as PrismaTransaction;
  return { tx, queryRaw, userUpdate };
}

function makeRunner(tx: PrismaTransaction): TransactionRunner<PrismaTransaction> {
  return {
    async run<T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>): Promise<Committed<T>> {
      const plan = await work(tx);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
}

function makeHasher(verifyResult: boolean): {
  hasher: PasswordHasher;
  hash: jest.Mock;
  verify: jest.Mock;
} {
  const hash = jest.fn().mockResolvedValue('new-hash');
  const verify = jest.fn().mockResolvedValue(verifyResult);
  const verifyDummy = jest.fn().mockResolvedValue(undefined);
  const hasher = { hash, verify, verifyDummy } as PasswordHasher;
  return { hasher, hash, verify };
}

function makeRefreshTokens(): { svc: RefreshTokenService; revokeAll: jest.Mock } {
  const revokeAll = jest.fn().mockResolvedValue(3);
  const svc = { revokeAllForUser: revokeAll } as unknown as RefreshTokenService;
  return { svc, revokeAll };
}

function makeAudit(): { audit: AuditWriter; append: jest.Mock } {
  const append = jest.fn().mockResolvedValue(undefined);
  const audit = { append } as unknown as AuditWriter;
  return { audit, append };
}

const DTO: PasswordChangeRequestDto = {
  currentPassword: 'OldPass1!',
  newPassword: 'NewPass1!',
};

describe('PasswordService.changePassword', () => {
  it('rejects when the new password equals the current password', async () => {
    const { tx, queryRaw } = makeTx([{ password_hash: 'h' }]);
    const { hasher, hash } = makeHasher(true);
    const { svc: refresh } = makeRefreshTokens();
    const { audit } = makeAudit();
    const service = new PasswordService(makeRunner(tx), hasher, refresh, audit);

    await expect(
      service.changePassword(
        'user-1',
        { currentPassword: 'Same1!', newPassword: 'Same1!' },
        makeCtx(),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    // No hashing or transaction work occurs on the validation short-circuit.
    expect(hash).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('hashes the new password, verifies the locked hash, updates, revokes, and audits', async () => {
    const { tx, userUpdate } = makeTx([{ password_hash: 'current-hash' }]);
    const { hasher, hash, verify } = makeHasher(true);
    const { svc: refresh, revokeAll } = makeRefreshTokens();
    const { audit, append } = makeAudit();
    const service = new PasswordService(makeRunner(tx), hasher, refresh, audit);

    const result = await service.changePassword('user-1', DTO, makeCtx());

    expect(result).toEqual({ passwordChanged: true });
    expect(hash).toHaveBeenCalledWith('NewPass1!');
    expect(verify).toHaveBeenCalledWith('OldPass1!', 'current-hash');
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: 'new-hash', tokenVersion: { increment: 1 } },
    });
    expect(revokeAll).toHaveBeenCalledWith(tx, 'user-1');
    expect(append).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'auth.password_change',
        entityType: 'User',
        entityId: 'user-1',
        afterState: { passwordChanged: true },
      }),
    );
  });

  it('throws AUTHENTICATION_REQUIRED when the locked user row is absent', async () => {
    const { tx, userUpdate } = makeTx([]);
    const { hasher, verify } = makeHasher(true);
    const { svc: refresh, revokeAll } = makeRefreshTokens();
    const { audit, append } = makeAudit();
    const service = new PasswordService(makeRunner(tx), hasher, refresh, audit);

    await expect(service.changePassword('user-1', DTO, makeCtx())).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED',
    });
    expect(verify).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
    expect(revokeAll).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
  });

  it('throws INVALID_CREDENTIALS when the current password does not match', async () => {
    const { tx, userUpdate } = makeTx([{ password_hash: 'current-hash' }]);
    const { hasher } = makeHasher(false);
    const { svc: refresh, revokeAll } = makeRefreshTokens();
    const { audit, append } = makeAudit();
    const service = new PasswordService(makeRunner(tx), hasher, refresh, audit);

    await expect(service.changePassword('user-1', DTO, makeCtx())).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(userUpdate).not.toHaveBeenCalled();
    expect(revokeAll).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
  });

  it('surfaces an ApplicationError instance for the validation guard', async () => {
    const { tx } = makeTx([{ password_hash: 'h' }]);
    const { hasher } = makeHasher(true);
    const { svc: refresh } = makeRefreshTokens();
    const { audit } = makeAudit();
    const service = new PasswordService(makeRunner(tx), hasher, refresh, audit);

    await expect(
      service.changePassword(
        'user-1',
        { currentPassword: 'Dup1!', newPassword: 'Dup1!' },
        makeCtx(),
      ),
    ).rejects.toBeInstanceOf(ApplicationError);
  });
});
