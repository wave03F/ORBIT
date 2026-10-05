import { NotificationService } from './notification.service';
import { PaginatedResult } from '../common/contracts/envelope';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';

const now = new Date('2026-07-01T12:00:00.000Z');
const USER = 'aaaa2222-3333-4444-8555-aaaaaaaaaaaa';
const OTHER = 'bbbb2222-3333-4444-8555-bbbbbbbbbbbb';
const NOTIFICATION = 'cccc2222-3333-4444-8555-cccccccccccc';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICATION,
    type: 'SHIPMENT_STATUS',
    title: 'Shipment status updated',
    body: 'body',
    shipmentId: 'ship-1',
    readAt: null as Date | null,
    createdAt: now,
    ...overrides,
  };
}

function harness() {
  const tx = {
    notification: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(row({ readAt: now })),
    },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    notification: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
  };
  const service = new NotificationService(runner, clock, prisma as unknown as PrismaService);
  return { service, tx, prisma };
}

describe('NotificationService.list', () => {
  it('scopes to the authenticated user with deterministic ordering', async () => {
    const h = harness();
    h.prisma.notification.count.mockResolvedValue(1);
    h.prisma.notification.findMany.mockResolvedValue([row()]);
    const result = await h.service.list(USER, {});
    expect(result).toBeInstanceOf(PaginatedResult);
    const args = h.prisma.notification.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.userId).toBe(USER);
    expect(args.orderBy[0]).toEqual({ createdAt: 'desc' });
    expect(args.orderBy[1]).toEqual({ id: 'desc' });
  });

  it('maps unread true and false to readAt predicates', async () => {
    const h = harness();
    await h.service.list(USER, { unread: true });
    expect(
      (h.prisma.notification.findMany.mock.calls[0]?.[0] as { where: { readAt: unknown } }).where
        .readAt,
    ).toBeNull();

    await h.service.list(USER, { unread: false });
    expect(
      (h.prisma.notification.findMany.mock.calls[1]?.[0] as { where: { readAt: unknown } }).where
        .readAt,
    ).toEqual({ not: null });
  });

  it('applies type and created range filters', async () => {
    const h = harness();
    await h.service.list(USER, {
      type: 'DELIVERY_EXCEPTION',
      createdFrom: '2026-01-01T00:00:00Z',
      createdTo: '2026-02-01T00:00:00Z',
      sortBy: 'readAt',
      sortOrder: 'asc',
    });
    const args = h.prisma.notification.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.type).toBe('DELIVERY_EXCEPTION');
    expect(args.where.createdAt).toBeDefined();
    expect(args.orderBy[0]).toEqual({ readAt: 'asc' });
  });

  it('rejects a reversed created range and a malformed timestamp', async () => {
    const h = harness();
    await expect(
      h.service.list(USER, {
        createdFrom: '2026-05-01T00:00:00Z',
        createdTo: '2026-01-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(h.service.list(USER, { createdFrom: 'nope' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('returns zero pagination totals for an empty collection', async () => {
    const h = harness();
    const result = await h.service.list(USER, {});
    expect(result.pagination).toMatchObject({
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });
});

describe('NotificationService.unreadCount', () => {
  it('counts only unread notifications for the user', async () => {
    const h = harness();
    h.prisma.notification.count.mockResolvedValue(3);
    await expect(h.service.unreadCount(USER)).resolves.toEqual({ count: 3 });
    expect(h.prisma.notification.count).toHaveBeenCalledWith({
      where: { userId: USER, readAt: null },
    });
  });
});

describe('NotificationService.markRead', () => {
  it('sets readAt once for an unread owned notification', async () => {
    const h = harness();
    h.prisma.notification.findUnique.mockResolvedValue({ ...row(), userId: USER });
    const view = await h.service.markRead(USER, NOTIFICATION);
    expect(view.readAt).toBe(now.toISOString());
    expect(h.tx.notification.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: { id: NOTIFICATION, userId: USER, readAt: null },
    });
  });

  it('preserves the original readAt and writes nothing when already read', async () => {
    const h = harness();
    const readAt = new Date('2026-06-01T00:00:00.000Z');
    h.prisma.notification.findUnique.mockResolvedValue({ ...row({ readAt }), userId: USER });
    const view = await h.service.markRead(USER, NOTIFICATION);
    expect(view.readAt).toBe(readAt.toISOString());
    expect(h.tx.notification.updateMany).not.toHaveBeenCalled();
  });

  it('404s for an absent notification or one owned by another user', async () => {
    const h = harness();
    h.prisma.notification.findUnique.mockResolvedValueOnce(null);
    await expect(h.service.markRead(USER, NOTIFICATION)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
    h.prisma.notification.findUnique.mockResolvedValueOnce({ ...row(), userId: OTHER });
    await expect(h.service.markRead(USER, NOTIFICATION)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});

describe('NotificationService.markAllRead', () => {
  it('writes nothing when there is no unread notification', async () => {
    const h = harness();
    h.prisma.notification.count.mockResolvedValue(0);
    await expect(h.service.markAllRead(USER)).resolves.toEqual({ updatedCount: 0 });
    expect(h.tx.notification.updateMany).not.toHaveBeenCalled();
  });

  it('marks every unread notification at one common time', async () => {
    const h = harness();
    h.prisma.notification.count.mockResolvedValue(4);
    h.tx.notification.updateMany.mockResolvedValue({ count: 4 });
    await expect(h.service.markAllRead(USER)).resolves.toEqual({ updatedCount: 4 });
    expect(h.tx.notification.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: { userId: USER, readAt: null },
      data: { readAt: now },
    });
  });
});
