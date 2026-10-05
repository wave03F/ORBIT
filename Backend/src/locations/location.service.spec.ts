import { Prisma } from '@prisma/client';
import { LocationService, toExactLocationView } from './location.service';
import type { AuditWriter } from '../audit/audit.writer';
import type { PrismaService } from '../persistence/prisma.service';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import type { Clock } from '../common/ports/clock.port';
import type { RequestContext } from '../common/contracts/request-context';
import type { ShipmentScopeResolver } from '../shipments/queries/shipment-scope.resolver';

const now = new Date('2026-09-01T10:00:00.000Z');
const USER = 'aaaa4444-5555-4666-8777-aaaaaaaaaaaa';
const SHIPMENT = 'bbbb4444-5555-4666-8777-bbbbbbbbbbbb';
const COURIER = 'cccc4444-5555-4666-8777-cccccccccccc';
const ASSIGNMENT = 'dddd4444-5555-4666-8777-dddddddddddd';

const clock: Clock = { now: () => now, monotonicMilliseconds: () => 0 };

const ctx: RequestContext = {
  requestId: 'req-location',
  receivedAt: now,
  method: 'POST',
  path: `/api/v1/shipments/${SHIPMENT}/location`,
  sourceIp: '203.0.113.50',
  userAgent: null,
  principal: null,
};

const dto = {
  latitude: 30.2672,
  longitude: -97.7431,
  accuracyMeters: 5,
  recordedAt: now.toISOString(),
};

function locationRow(overrides: Record<string, unknown> = {}) {
  return {
    latitude: new Prisma.Decimal(30.2672),
    longitude: new Prisma.Decimal(-97.7431),
    accuracyMeters: new Prisma.Decimal(5),
    headingDegrees: null,
    speedMetersPerSecond: null,
    recordedAt: now,
    ...overrides,
  };
}

function harness(status = 'IN_TRANSIT') {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    shipment: {
      findUnique: jest.fn().mockResolvedValue({ id: SHIPMENT, status, version: 4 }),
    },
    assignment: {
      findFirst: jest.fn().mockResolvedValue({ id: ASSIGNMENT, courierId: COURIER }),
    },
    courierLocation: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue(locationRow()),
      deleteMany: jest.fn().mockResolvedValue({ count: 7 }),
    },
  };
  const runner: TransactionRunner<PrismaTransaction> = {
    run: async <T>(work: (t: PrismaTransaction) => Promise<CommitPlan<T>>) => {
      const plan = await work(tx as unknown as PrismaTransaction);
      return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
    },
  };
  const prisma = { courierLocation: { findFirst: jest.fn().mockResolvedValue(locationRow()) } };
  const audit = { append: jest.fn().mockResolvedValue(undefined) };
  const scope = {
    factsFor: jest.fn().mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: null,
      ownCourierId: COURIER,
      isOwner: false,
      hasActiveAssignment: true,
      hasHistoricalAssignment: false,
    }),
  };
  const service = new LocationService(
    runner,
    clock,
    prisma as unknown as PrismaService,
    audit as unknown as AuditWriter,
    scope as unknown as ShipmentScopeResolver,
  );
  return { service, tx, prisma, audit, scope };
}

describe('toExactLocationView', () => {
  it('exposes exactly the Exact_Location_View keys as numbers', () => {
    const view = toExactLocationView(
      locationRow({
        headingDegrees: new Prisma.Decimal(90),
        speedMetersPerSecond: new Prisma.Decimal(2),
      }),
    );
    expect(Object.keys(view).sort()).toEqual(
      [
        'accuracyMeters',
        'headingDegrees',
        'latitude',
        'longitude',
        'recordedAt',
        'speedMetersPerSecond',
      ].sort(),
    );
    expect(view.headingDegrees).toBe(90);
    expect(view.speedMetersPerSecond).toBe(2);
  });

  it('preserves null optional measurements', () => {
    const view = toExactLocationView(locationRow());
    expect(view.headingDegrees).toBeNull();
    expect(view.speedMetersPerSecond).toBeNull();
  });
});

describe('LocationService.record', () => {
  it('persists one location with a coordinate-free audit and emits after commit', async () => {
    const h = harness();
    const view = await h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER');
    expect(view.latitude).toBe(30.2672);
    expect(h.tx.courierLocation.create).toHaveBeenCalledTimes(1);
    const auditArg = h.audit.append.mock.calls[0]?.[1] as { afterState: Record<string, unknown> };
    expect(JSON.stringify(auditArg.afterState)).not.toContain('30.2672');
    expect(auditArg.afterState.accepted).toBe(true);
  });

  it('rejects a non-courier role and a courier without an active assignment', async () => {
    const h = harness();
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'ADMIN')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
    h.scope.factsFor.mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: null,
      ownCourierId: COURIER,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: true,
    });
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('rejects a shipment outside an active delivery status', async () => {
    const h = harness('ASSIGNED');
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
    expect(h.tx.courierLocation.create).not.toHaveBeenCalled();
  });

  it('accepts recordedAt at both window boundaries', async () => {
    const h = harness();
    const earliest = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    await expect(
      h.service.record(SHIPMENT, { ...dto, recordedAt: earliest }, ctx, USER, 'COURIER'),
    ).resolves.toBeDefined();
    const latest = new Date(now.getTime() + 30 * 1000).toISOString();
    await expect(
      h.service.record(SHIPMENT, { ...dto, recordedAt: latest }, ctx, USER, 'COURIER'),
    ).resolves.toBeDefined();
  });

  it('rejects recordedAt immediately outside either boundary', async () => {
    const h = harness();
    const tooEarly = new Date(now.getTime() - 5 * 60 * 1000 - 1000).toISOString();
    const tooLate = new Date(now.getTime() + 30 * 1000 + 1000).toISOString();
    await expect(
      h.service.record(SHIPMENT, { ...dto, recordedAt: tooEarly }, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      h.service.record(SHIPMENT, { ...dto, recordedAt: tooLate }, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects a malformed recordedAt', async () => {
    const h = harness();
    await expect(
      h.service.record(SHIPMENT, { ...dto, recordedAt: 'nope' }, ctx, USER, 'COURIER'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rate limits a second accepted location inside one second', async () => {
    const h = harness();
    h.tx.courierLocation.findFirst.mockResolvedValue({
      recordedAt: new Date(now.getTime() - 500),
      receivedAt: new Date(now.getTime() - 500),
    });
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 1,
    });
  });

  it('rejects a recordedAt equal to or older than the newest for the assignment', async () => {
    const h = harness();
    h.tx.courierLocation.findFirst.mockResolvedValue({
      recordedAt: now,
      receivedAt: new Date(now.getTime() - 5000),
    });
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'STALE_LOCATION',
    });

    h.tx.courierLocation.findFirst.mockResolvedValue({
      recordedAt: new Date(now.getTime() + 1000),
      receivedAt: new Date(now.getTime() - 5000),
    });
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'STALE_LOCATION',
    });
  });

  it('rejects when the active assignment belongs to another courier', async () => {
    const h = harness();
    h.tx.assignment.findFirst.mockResolvedValue({ id: ASSIGNMENT, courierId: 'other-courier' });
    await expect(h.service.record(SHIPMENT, dto, ctx, USER, 'COURIER')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });

  it('persists optional heading and speed when supplied', async () => {
    const h = harness();
    await h.service.record(
      SHIPMENT,
      { ...dto, headingDegrees: 180, speedMetersPerSecond: 9.5 },
      ctx,
      USER,
      'COURIER',
    );
    const data = (
      h.tx.courierLocation.create.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    expect(data.headingDegrees).not.toBeNull();
    expect(data.speedMetersPerSecond).not.toBeNull();
  });
});

describe('LocationService.latest', () => {
  it('returns the newest location for an owner, active courier, or admin', async () => {
    const h = harness();
    await expect(h.service.latest(SHIPMENT, USER, 'COURIER')).resolves.toMatchObject({
      latitude: 30.2672,
    });
    const args = h.prisma.courierLocation.findFirst.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy).toEqual([{ recordedAt: 'desc' }, { receivedAt: 'desc' }, { id: 'desc' }]);
  });

  it('404s for an out-of-scope caller and when no location is retained', async () => {
    const h = harness();
    h.scope.factsFor.mockResolvedValue({
      exists: true,
      shipmentId: SHIPMENT,
      customerId: 'customer-1',
      ownCustomerId: 'other-customer',
      ownCourierId: null,
      isOwner: false,
      hasActiveAssignment: false,
      hasHistoricalAssignment: false,
    });
    await expect(h.service.latest(SHIPMENT, USER, 'CUSTOMER')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });

    const h2 = harness();
    h2.prisma.courierLocation.findFirst.mockResolvedValue(null);
    await expect(h2.service.latest(SHIPMENT, USER, 'ADMIN')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});

describe('LocationService.runRetention', () => {
  it('deletes locations older than the cutoff and audits the count', async () => {
    const h = harness();
    const result = await h.service.runRetention('maintenance-1');
    expect(result.deletedCount).toBe(7);
    const where = (
      h.tx.courierLocation.deleteMany.mock.calls[0]?.[0] as {
        where: { recordedAt: { lt: Date } };
      }
    ).where;
    const expectedCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    expect(where.recordedAt.lt.getTime()).toBe(expectedCutoff.getTime());
    const auditArg = h.audit.append.mock.calls[0]?.[1] as { afterState: Record<string, unknown> };
    expect(auditArg.afterState.deletedCount).toBe(7);
  });
});
