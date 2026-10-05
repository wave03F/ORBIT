import { RefreshTokenService, IssueContext } from './refresh-token.service';
import { JwtService, SignedToken } from './jwt/jwt.service';
import { hashRefreshToken } from './crypto/refresh-token-hash.util';
import type { Clock } from '../common/ports/clock.port';
import type { UuidSource } from '../common/ports/uuid.port';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

/**
 * Deterministic unit specs for RefreshTokenService. All persistence is mocked
 * through a hand-rolled transaction double; the JwtService is replaced with a
 * stub that returns a predictable signed token. No DB or network is touched.
 */

const NOW = new Date('2026-02-01T00:00:00.000Z');

class FixedClock implements Clock {
  now(): Date {
    return NOW;
  }
  monotonicMilliseconds(): number {
    return 0;
  }
}

class SequenceUuid implements UuidSource {
  private n = 0;
  private readonly values: string[];
  constructor(values: string[]) {
    this.values = values;
  }
  v4(): string {
    const v = this.values[this.n] ?? `uuid-${this.n}`;
    this.n += 1;
    return v;
  }
}

function makeJwtStub(): JwtService {
  const signRefreshToken = jest.fn(
    (input: { userId: string; jti: string; familyId: string }): SignedToken => ({
      token: `rt.${input.userId}.${input.jti}.${input.familyId}`,
      issuedAtEpochSeconds: 1000,
      expiresAtEpochSeconds: 1000 + 604800,
    }),
  );
  return { signRefreshToken } as unknown as JwtService;
}

interface TxMocks {
  tx: PrismaTransaction;
  create: jest.Mock;
  update: jest.Mock;
  updateMany: jest.Mock;
}

function makeTx(createdId = 'row-new'): TxMocks {
  const create = jest.fn().mockResolvedValue({ id: createdId });
  const update = jest.fn().mockResolvedValue({});
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const tx = {
    refreshToken: { create, update, updateMany },
  } as unknown as PrismaTransaction;
  return { tx, create, update, updateMany };
}

const CTX: IssueContext = { createdByIp: '203.0.113.9', userAgent: 'jest' };

describe('RefreshTokenService.issueNewFamily', () => {
  it('generates a family id and persists only the token hash', async () => {
    const uuid = new SequenceUuid(['fam-1', 'jti-1']);
    const svc = new RefreshTokenService(new FixedClock(), uuid, makeJwtStub());
    const { tx, create } = makeTx('row-1');

    const issued = await svc.issueNewFamily(tx, 'user-1', CTX);

    expect(issued.familyId).toBe('fam-1');
    expect(issued.jti).toBe('jti-1');
    expect(issued.recordId).toBe('row-1');
    expect(issued.plaintext).toBe('rt.user-1.jti-1.fam-1');

    const data = create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(hashRefreshToken(issued.plaintext));
    expect(data).not.toHaveProperty('token');
    expect(data.userId).toBe('user-1');
    expect(data.familyId).toBe('fam-1');
    expect(data.jti).toBe('jti-1');
    expect(data.expiresAt).toEqual(new Date((1000 + 604800) * 1000));
  });

  it('truncates createdByIp to 45 chars and userAgent to 512 chars', async () => {
    const uuid = new SequenceUuid(['fam', 'jti']);
    const svc = new RefreshTokenService(new FixedClock(), uuid, makeJwtStub());
    const { tx, create } = makeTx();

    await svc.issueNewFamily(tx, 'user-1', {
      createdByIp: 'x'.repeat(100),
      userAgent: 'y'.repeat(600),
    });

    const data = create.mock.calls[0][0].data;
    expect(data.createdByIp).toHaveLength(45);
    expect(data.userAgent).toHaveLength(512);
  });

  it('stores a null userAgent when none is provided', async () => {
    const uuid = new SequenceUuid(['fam', 'jti']);
    const svc = new RefreshTokenService(new FixedClock(), uuid, makeJwtStub());
    const { tx, create } = makeTx();

    await svc.issueNewFamily(tx, 'user-1', { createdByIp: '1.2.3.4', userAgent: null });

    expect(create.mock.calls[0][0].data.userAgent).toBeNull();
  });
});

describe('RefreshTokenService.rotate', () => {
  it('revokes the presented record, persists a replacement, and links them', async () => {
    const uuid = new SequenceUuid(['new-jti']);
    const svc = new RefreshTokenService(new FixedClock(), uuid, makeJwtStub());
    const { tx, create, update, updateMany } = makeTx('replacement-row');

    const result = await svc.rotate(tx, 'presented-row', 'user-1', 'fam-1', CTX);

    expect(result).not.toBeNull();
    expect(result?.recordId).toBe('replacement-row');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'presented-row', revokedAt: null },
      data: { revokedAt: NOW },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'presented-row' },
      data: { replacedByTokenId: 'replacement-row' },
    });
  });

  it('returns null without persisting when the conditional revoke loses', async () => {
    const uuid = new SequenceUuid(['x']);
    const svc = new RefreshTokenService(new FixedClock(), uuid, makeJwtStub());
    const { tx, create, update, updateMany } = makeTx();
    updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await svc.rotate(tx, 'presented-row', 'user-1', 'fam-1', CTX);

    expect(result).toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('RefreshTokenService.detectReuse', () => {
  it('stamps reuseDetectedAt and revokes the active family, returning the count', async () => {
    const svc = new RefreshTokenService(new FixedClock(), new SequenceUuid([]), makeJwtStub());
    const { tx, update, updateMany } = makeTx();
    updateMany.mockResolvedValueOnce({ count: 3 });

    const revoked = await svc.detectReuse(tx, 'presented-row', 'fam-1');

    expect(revoked).toBe(3);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'presented-row' },
      data: { reuseDetectedAt: NOW },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: NOW },
    });
  });
});

describe('RefreshTokenService.revokeOne', () => {
  it('conditionally revokes a single active token and returns rows changed', async () => {
    const svc = new RefreshTokenService(new FixedClock(), new SequenceUuid([]), makeJwtStub());
    const { tx, updateMany } = makeTx();
    updateMany.mockResolvedValueOnce({ count: 1 });

    const count = await svc.revokeOne(tx, 'row-1');

    expect(count).toBe(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'row-1', revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it('returns zero when the token was already revoked', async () => {
    const svc = new RefreshTokenService(new FixedClock(), new SequenceUuid([]), makeJwtStub());
    const { tx, updateMany } = makeTx();
    updateMany.mockResolvedValueOnce({ count: 0 });

    expect(await svc.revokeOne(tx, 'row-1')).toBe(0);
  });
});

describe('RefreshTokenService.revokeAllForUser', () => {
  it('revokes every active token for a user and returns the count', async () => {
    const svc = new RefreshTokenService(new FixedClock(), new SequenceUuid([]), makeJwtStub());
    const { tx, updateMany } = makeTx();
    updateMany.mockResolvedValueOnce({ count: 5 });

    const count = await svc.revokeAllForUser(tx, 'user-1');

    expect(count).toBe(5);
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: NOW },
    });
  });
});
