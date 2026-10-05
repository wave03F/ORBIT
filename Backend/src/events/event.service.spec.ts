import { EventService } from './event.service';
import { PaginatedResult } from '../common/contracts/envelope';
import type { AuditWriter } from '../audit/audit.writer';
import type { NotificationWriter } from '../notifications/notification.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext } from '../common/contracts/request-context';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';
import type { EventSequenceWriter } from './event-sequence.writer';

const now = new Date('2026-08-01T12:00:00.000Z');
const USER = 'aaaa3333-4444-4555-8666-aaaaaaaaaaaa';
const OWNER_USER = 'bbbb3333-4444-4555-8666-bbbbbbbbbbbb';
const SHIPMENT = 'cccc3333-4444-4555-8666-cccccccccccc';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

const ctx: RequestContext = {
  requestId: 'req-event',
  receivedAt: now,
  method: 'POST',
  path: `/api/v1/shipments/${SHIPMENT}/events`,
  sourceIp: '203.0.113.40',
  userAgent: null,
  principal: null,
};

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'event-1',
    shipmentId: SHIPMENT,
    sequence: 2,
    type: 'NOTE',
    fromStatus: null,
    toStatus: null,
    description: 'Left with reception',
    reasonCode: null,
    locationText: null,
    visibility: 'INTERNAL',
    actorUserId: USER,
    occurredAt: now,
    createdAt: now,
    ...overrides,
  };
}

function harness(status = 'IN_TRANSIT') {
  const tx = {
    shipment: {
      findUnique: jest.fn().mockResolvedValue({
        id: SHIPMENT,
        status,
        trackingNumber: 'ORB-ABCDEF123456',
        customer: { userId: OWNER_USER },
      }),
    },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    deliveryEvent: { findUniqueOrThrow: jest.fn().mockResolvedValue(eventRow()) },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = {
    deliveryEvent: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const events = {
    lock: jest.fn().mockResolvedValue(undefined),
    append: jest.fn().mockResolvedValue({ id: 'event-1', sequence: 2 }),
  };
  const notifications = { persist: jest.fn().mockResolvedValue([]) };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: null,
      ownCourierId: 'courier-1',
      isOwner: false,
      hasActiveAssignment: true,
      hasHistoricalAssignment: false,
    }),
    assertReadable: jest.fn().mockReturnValue('FULL'),
    canSeeInternalEvents: jest.fn().mockReturnValue(true),
  };
  const service = new EventService(
    runner,
    clock,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
    events as unknown as EventSequenceWriter,
    notifications as unknown as NotificationWriter,
    scope as unknown as ShipmentScopeResolver,
  );
  return { service, tx, prisma, audit, events, notifications, scope };
}

const noteDto = {
  type: 'NOTE' as const,
  description: 'Left with reception',
  visibility: 'INTERNAL' as const,
};

describe('EventService.appendManual', () => {
  it('appends a NOTE with the next sequence and creates no notification', async () => {
    const h = harness();
    const view = await h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'COURIER');
    expect(view.sequence).toBe(2);
    expect(h.events.lock).toHaveBeenCalledTimes(1);
    expect(h.audit.append).toHaveBeenCalledTimes(1);
    const persistArg = h.notifications.persist.mock.calls[0]?.[1] as {
      recipients: unknown[];
    };
    expect(persistArg.recipients).toEqual([]);
  });

  it('notifies the owner and active admins for an EXCEPTION', async () => {
    const h = harness();
    h.tx.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);
    await h.service.appendManual(
      SHIPMENT,
      { ...noteDto, type: 'EXCEPTION', visibility: 'PUBLIC' },
      ctx,
      USER,
      'ADMIN',
    );
    const recipients = (
      h.notifications.persist.mock.calls[0]?.[1] as {
        recipients: Array<{ userId: string; type: string }>;
      }
    ).recipients;
    expect(recipients).toEqual([
      { userId: OWNER_USER, type: 'DELIVERY_EXCEPTION' },
      { userId: 'admin-1', type: 'DELIVERY_EXCEPTION' },
    ]);
  });

  it('denies a CUSTOMER before any query', async () => {
    const h = harness();
    await expect(
      h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'CUSTOMER'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(h.scope.factsFor).not.toHaveBeenCalled();
  });

  it('404s for an absent shipment and for a courier without an active assignment', async () => {
    const h = harness();
    h.scope.factsFor.mockResolvedValueOnce({
      exists: false,
      shipmentId: SHIPMENT,
      customerId: null,
      ownCustomerId: null,
      ownCourierId: 'courier-1',
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
    await expect(
      h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });

    h.scope.factsFor.mockResolvedValueOnce({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: null,
      ownCourierId: 'courier-1',
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: true,
    });
    await expect(
      h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('rejects a manual event on a terminal shipment', async () => {
    const h = harness('DELIVERED');
    await expect(
      h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(h.events.append).not.toHaveBeenCalled();
  });

  it('defaults an omitted occurredAt to server receipt time', async () => {
    const h = harness();
    await h.service.appendManual(SHIPMENT, noteDto, ctx, USER, 'ADMIN');
    const appended = h.events.append.mock.calls[0]?.[1] as { occurredAt: Date };
    expect(appended.occurredAt).toBe(now);
  });

  it('accepts occurredAt at both window boundaries', async () => {
    const h = harness();
    const earliest = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const latest = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
    await expect(
      h.service.appendManual(SHIPMENT, { ...noteDto, occurredAt: earliest }, ctx, USER, 'ADMIN'),
    ).resolves.toBeDefined();
    await expect(
      h.service.appendManual(SHIPMENT, { ...noteDto, occurredAt: latest }, ctx, USER, 'ADMIN'),
    ).resolves.toBeDefined();
  });

  it('rejects occurredAt immediately outside either boundary', async () => {
    const h = harness();
    const tooEarly = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1000).toISOString();
    const tooLate = new Date(now.getTime() + 5 * 60 * 1000 + 1000).toISOString();
    await expect(
      h.service.appendManual(SHIPMENT, { ...noteDto, occurredAt: tooEarly }, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      h.service.appendManual(SHIPMENT, { ...noteDto, occurredAt: tooLate }, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects a malformed occurredAt', async () => {
    const h = harness();
    await expect(
      h.service.appendManual(SHIPMENT, { ...noteDto, occurredAt: 'nope' }, ctx, USER, 'ADMIN'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('EventService.list', () => {
  it('restricts an owner to PUBLIC events ordered by sequence desc', async () => {
    const h = harness();
    h.scope.canSeeInternalEvents.mockReturnValue(false);
    const result = await h.service.list(SHIPMENT, {}, USER, 'CUSTOMER');
    expect(result).toBeInstanceOf(PaginatedResult);
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.visibility).toBe('PUBLIC');
    expect(args.orderBy).toEqual([{ sequence: 'desc' }]);
  });

  it('lets an assigned courier or admin filter visibility explicitly', async () => {
    const h = harness();
    await h.service.list(SHIPMENT, { visibility: 'INTERNAL' }, USER, 'ADMIN');
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.visibility).toBe('INTERNAL');
  });

  it('breaks equal occurredAt values by sequence in the same direction', async () => {
    const h = harness();
    await h.service.list(SHIPMENT, { sortBy: 'occurredAt', sortOrder: 'asc' }, USER, 'ADMIN');
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy).toEqual([{ occurredAt: 'asc' }, { sequence: 'asc' }]);
  });

  it('applies type and occurrence range filters', async () => {
    const h = harness();
    await h.service.list(
      SHIPMENT,
      {
        type: 'EXCEPTION',
        occurredFrom: '2026-01-01T00:00:00Z',
        occurredTo: '2026-02-01T00:00:00Z',
      },
      USER,
      'ADMIN',
    );
    const args = h.prisma.deliveryEvent.findMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.type).toBe('EXCEPTION');
    expect(args.where.occurredAt).toBeDefined();
  });

  it('rejects a reversed occurrence range before any query', async () => {
    const h = harness();
    await expect(
      h.service.list(
        SHIPMENT,
        { occurredFrom: '2026-05-01T00:00:00Z', occurredTo: '2026-01-01T00:00:00Z' },
        USER,
        'ADMIN',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.prisma.deliveryEvent.findMany).not.toHaveBeenCalled();
  });
});
