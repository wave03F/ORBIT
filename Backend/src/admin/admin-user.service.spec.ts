import { AdminUserService } from './admin-user.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { RefreshTokenService } from '../auth/refresh-token.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { RequestContext } from '../common/contracts/request-context';

const now = new Date('2026-03-01T00:00:00.000Z');
const ACTOR = '9f1d4e0c-2a7b-4f3d-8c1e-5b6a7d8e9f01';
const TARGET = '33333333-4444-4555-8666-777777777777';

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TARGET,
    email: 'target@example.com',
    passwordHash: 'hash',
    firstName: 'Tar',
    lastName: 'Get',
    phone: '+15550000030',
    role: 'COURIER' as const,
    isActive: true,
    tokenVersion: 3,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const ctx: RequestContext = {
  requestId: 'req-4',
  receivedAt: now,
  method: 'PATCH',
  path: `/api/v1/admin/users/${TARGET}/status`,
  sourceIp: '203.0.113.12',
  userAgent: 'jest',
  principal: null,
};

function harness() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: TARGET }]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    user: {
      update: jest.fn(),
      // The deactivate path re-reads the target inside the transaction and, for
      // an ADMIN target, counts remaining active administrators.
      findUnique: jest.fn().mockResolvedValue({
        id: TARGET,
        role: 'COURIER',
        isActive: true,
      }),
      count: jest.fn().mockResolvedValue(2),
    },
    courier: { findUnique: jest.fn().mockResolvedValue(null) },
    assignment: { count: jest.fn().mockResolvedValue(0) },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = { user: { findUnique: jest.fn() } };
  const refreshTokens = { revokeAllForUser: jest.fn().mockResolvedValue(2) };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const service = new AdminUserService(
    runner,
    prisma as unknown as PrismaService,
    refreshTokens as unknown as RefreshTokenService,
    audit as unknown as AuditWriter,
  );
  return { service, tx, prisma, refreshTokens, audit };
}

describe('AdminUserService.setStatus', () => {
  it('404s for an absent user', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('is a zero-write success when the submitted value already matches', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    const view = await h.service.setStatus(TARGET, { isActive: true }, ctx, ACTOR);
    expect(view.isActive).toBe(true);
    expect(h.tx.user.update).not.toHaveBeenCalled();
    expect(h.audit.append).not.toHaveBeenCalled();
    expect(h.refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('deactivates: increments token version once, revokes tokens, audits', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    h.tx.user.update.mockResolvedValue(userRow({ isActive: false, tokenVersion: 4 }));
    const view = await h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR);
    expect(view.isActive).toBe(false);
    expect(h.tx.user.update.mock.calls[0]?.[0]).toMatchObject({
      data: { isActive: false, tokenVersion: { increment: 1 } },
    });
    expect(h.refreshTokens.revokeAllForUser).toHaveBeenCalledTimes(1);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });

  it('rejects deactivating a courier on an active delivery with ASSIGNMENT_CONFLICT', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    h.tx.courier.findUnique.mockResolvedValue({ id: 'courier-1' });
    h.tx.assignment.count.mockResolvedValue(1);
    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'ASSIGNMENT_CONFLICT' });
    expect(h.tx.user.update).not.toHaveBeenCalled();
    expect(h.refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
    // A sanitized denial audit is still appended.
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });

  it('allows deactivating a courier without a blocking assignment', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    h.tx.courier.findUnique.mockResolvedValue({ id: 'courier-1' });
    h.tx.assignment.count.mockResolvedValue(0);
    h.tx.user.update.mockResolvedValue(userRow({ isActive: false, tokenVersion: 4 }));
    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).resolves.toMatchObject({ isActive: false });
  });

  it('activates and preserves token version and refresh history', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: false }));
    h.tx.user.update.mockResolvedValue(userRow({ isActive: true }));
    const view = await h.service.setStatus(TARGET, { isActive: true }, ctx, ACTOR);
    expect(view.isActive).toBe(true);
    expect(h.tx.user.update.mock.calls[0]?.[0]).toMatchObject({ data: { isActive: true } });
    expect(h.refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });
});

describe('AdminUserService last-active-ADMIN invariant', () => {
  it('denies deactivating the only active ADMIN and audits the denial', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ role: 'ADMIN', isActive: true }));
    h.tx.user.findUnique.mockResolvedValue({ id: TARGET, role: 'ADMIN', isActive: true });
    h.tx.user.count.mockResolvedValue(1);

    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'ASSIGNMENT_CONFLICT' });

    expect(h.tx.user.update).not.toHaveBeenCalled();
    expect(h.refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
    const auditArg = h.audit.append.mock.calls[0]?.[1] as {
      action: string;
      afterState: Record<string, unknown>;
    };
    expect(auditArg.action).toBe('admin.user_deactivate_denied');
    expect(auditArg.afterState.reason).toBe('LAST_ACTIVE_ADMIN');
  });

  it('allows deactivating an ADMIN while another active ADMIN remains', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ role: 'ADMIN', isActive: true }));
    h.tx.user.findUnique.mockResolvedValue({ id: TARGET, role: 'ADMIN', isActive: true });
    h.tx.user.count.mockResolvedValue(2);
    h.tx.user.update.mockResolvedValue(
      userRow({ role: 'ADMIN', isActive: false, tokenVersion: 4 }),
    );

    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).resolves.toMatchObject({ isActive: false });
    expect(h.refreshTokens.revokeAllForUser).toHaveBeenCalledTimes(1);
  });

  it('acquires the global advisory lock before counting administrators', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ role: 'ADMIN', isActive: true }));
    h.tx.user.findUnique.mockResolvedValue({ id: TARGET, role: 'ADMIN', isActive: true });
    h.tx.user.count.mockResolvedValue(2);
    h.tx.user.update.mockResolvedValue(userRow({ role: 'ADMIN', isActive: false }));
    await h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR);
    expect(h.tx.$executeRaw).toHaveBeenCalled();
  });

  it('does not take the admin lock for a non-ADMIN target', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    h.tx.user.update.mockResolvedValue(userRow({ isActive: false, tokenVersion: 4 }));
    await h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR);
    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('404s when the target disappears inside the transaction', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow({ isActive: true }));
    h.tx.user.findUnique.mockResolvedValue(null);
    await expect(
      h.service.setStatus(TARGET, { isActive: false }, ctx, ACTOR),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});
