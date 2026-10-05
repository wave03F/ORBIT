import { UserService } from './user.service';
import { ApplicationError } from '../common/errors/application-error';
import type { AuditWriter } from '../audit/audit.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { RequestContext } from '../common/contracts/request-context';

const now = new Date('2026-03-01T00:00:00.000Z');

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51',
    email: 'u@example.com',
    passwordHash: 'hash',
    firstName: 'First',
    lastName: 'Last',
    phone: '+15550000001',
    role: 'CUSTOMER' as const,
    isActive: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const ctx: RequestContext = {
  requestId: 'req-1',
  receivedAt: now,
  method: 'PATCH',
  path: '/api/v1/users/me',
  sourceIp: '203.0.113.9',
  userAgent: 'jest',
  principal: null,
};

interface Harness {
  service: UserService;
  tx: { user: { findUnique: jest.Mock; update: jest.Mock } };
  audit: { append: jest.Mock };
  prisma: { user: { findUnique: jest.Mock } };
}

function harness(): Harness {
  const tx = {
    user: { findUnique: jest.fn(), update: jest.fn() },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = { user: { findUnique: jest.fn() } };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const service = new UserService(
    runner,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
  );
  return { service, tx, audit, prisma };
}

describe('UserService.getMe', () => {
  it('returns the User_View for an existing user', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(userRow());
    const view = await h.service.getMe('ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51');
    expect(view.email).toBe('u@example.com');
    expect((view as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    expect((view as unknown as Record<string, unknown>).tokenVersion).toBeUndefined();
  });

  it('throws when the user is absent', async () => {
    const h = harness();
    h.prisma.user.findUnique.mockResolvedValue(null);
    await expect(h.service.getMe('missing')).rejects.toBeInstanceOf(ApplicationError);
  });
});

describe('UserService.updateMe', () => {
  it('updates only the supplied fields and audits the change', async () => {
    const h = harness();
    h.tx.user.findUnique.mockResolvedValue(userRow());
    h.tx.user.update.mockResolvedValue(userRow({ firstName: 'Renamed' }));

    const view = await h.service.updateMe(
      'ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51',
      { firstName: 'Renamed' },
      ctx,
    );

    expect(view.firstName).toBe('Renamed');
    expect(h.tx.user.update).toHaveBeenCalledWith({
      where: { id: 'ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51' },
      data: { firstName: 'Renamed' },
    });
    expect(h.audit.append).toHaveBeenCalledTimes(1);
  });

  it('passes all three fields when supplied', async () => {
    const h = harness();
    h.tx.user.findUnique.mockResolvedValue(userRow());
    h.tx.user.update.mockResolvedValue(userRow());
    await h.service.updateMe(
      'ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51',
      { firstName: 'A', lastName: 'B', phone: '+15550000002' },
      ctx,
    );
    expect(h.tx.user.update).toHaveBeenCalledWith({
      where: { id: 'ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51' },
      data: { firstName: 'A', lastName: 'B', phone: '+15550000002' },
    });
  });

  it('rejects an empty update without opening a write', async () => {
    const h = harness();
    await expect(
      h.service.updateMe('ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51', {}, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.tx.user.update).not.toHaveBeenCalled();
  });

  it('throws when the user disappears inside the transaction', async () => {
    const h = harness();
    h.tx.user.findUnique.mockResolvedValue(null);
    await expect(
      h.service.updateMe('ca4d7f2e-7b27-4bb2-bf0a-9c4bd1f6ad51', { firstName: 'X' }, ctx),
    ).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
  });
});
