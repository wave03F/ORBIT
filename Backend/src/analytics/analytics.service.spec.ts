import { AnalyticsService } from './analytics.service';
import type { PrismaService } from '../persistence/prisma.service';
import type { Clock } from '../common/ports/clock.port';

const RECEIVED = new Date('2026-06-20T00:00:00.000Z');
const clock: Clock = { now: () => RECEIVED, monotonicMilliseconds: () => 0 };

const FROM = '2026-06-01T00:00:00Z';
const TO = '2026-07-01T00:00:00Z';

function lifecycle(overrides: Record<string, Date | null> = {}) {
  return {
    createdAt: null,
    confirmedAt: null,
    assignedAt: null,
    pickedUpAt: null,
    inTransitAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    deliveryFailedAt: null,
    cancelledAt: null,
    returnedAt: null,
    ...overrides,
  };
}

function harness() {
  const prisma = {
    shipment: { findMany: jest.fn().mockResolvedValue([]) },
    customer: { count: jest.fn().mockResolvedValue(0) },
    courier: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    assignment: { findMany: jest.fn().mockResolvedValue([]) },
    deliveryEvent: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new AnalyticsService(clock, prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('AnalyticsService.overview', () => {
  it('counts each status from its mapped timestamp inside the interval', async () => {
    const h = harness();
    h.prisma.shipment.findMany.mockResolvedValue([
      lifecycle({
        createdAt: new Date('2026-06-05T00:00:00Z'),
        confirmedAt: new Date('2026-06-06T00:00:00Z'),
        deliveredAt: new Date('2026-06-07T00:00:00Z'),
      }),
      lifecycle({
        createdAt: new Date('2026-06-10T00:00:00Z'),
        cancelledAt: new Date('2026-06-11T00:00:00Z'),
      }),
      // Outside the interval entirely.
      lifecycle({ createdAt: new Date('2026-05-01T00:00:00Z') }),
    ]);
    h.prisma.customer.count.mockResolvedValue(4);
    h.prisma.courier.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);

    const view = await h.service.overview({ from: FROM, to: TO });
    expect(view.totalShipments).toBe(2);
    expect(view.created).toBe(2);
    expect(view.confirmed).toBe(1);
    expect(view.delivered).toBe(1);
    expect(view.cancelled).toBe(1);
    expect(view.returned).toBe(0);
    expect(view.deliveredShipments).toBe(view.delivered);
    expect(view.cancelledShipments).toBe(view.cancelled);
    expect(view.activeCustomers).toBe(4);
  });

  it('excludes the upper bound from every count', async () => {
    const h = harness();
    h.prisma.shipment.findMany.mockResolvedValue([
      lifecycle({ createdAt: new Date(TO) }),
      lifecycle({ createdAt: new Date(FROM) }),
    ]);
    const view = await h.service.overview({ from: FROM, to: TO });
    expect(view.created).toBe(1);
  });

  it('returns only non-negative integers and no prohibited field', async () => {
    const h = harness();
    const view = await h.service.overview({ from: FROM, to: TO });
    for (const value of Object.values(view)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value as number).toBeGreaterThanOrEqual(0);
    }
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('trackingNumber');
    expect(serialized).not.toContain('description');
    expect(serialized).not.toContain('latitude');
  });
});

describe('AnalyticsService.shipments', () => {
  it('returns one row per day bucket with UTC bucket starts', async () => {
    const h = harness();
    h.prisma.shipment.findMany.mockResolvedValue([
      lifecycle({ createdAt: new Date('2026-06-02T05:00:00Z') }),
      lifecycle({ createdAt: new Date('2026-06-02T23:00:00Z') }),
      lifecycle({ createdAt: new Date('2026-06-03T01:00:00Z') }),
    ]);
    const rows = await h.service.shipments({
      from: '2026-06-02T00:00:00Z',
      to: '2026-06-04T00:00:00Z',
      bucket: 'day',
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.bucketStart).toBe('2026-06-02T00:00:00.000Z');
    expect(rows[0]?.created).toBe(2);
    expect(rows[1]?.created).toBe(1);
  });

  it('exposes exactly the declared bucket fields', async () => {
    const h = harness();
    const rows = await h.service.shipments({
      from: '2026-06-02T00:00:00Z',
      to: '2026-06-03T00:00:00Z',
    });
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      [
        'assigned',
        'bucketStart',
        'cancelled',
        'confirmed',
        'created',
        'delivered',
        'deliveryFailed',
        'inTransit',
        'outForDelivery',
        'pickedUp',
        'returned',
      ].sort(),
    );
  });

  it('counts only within the intersection of bucket and interval', async () => {
    const h = harness();
    h.prisma.shipment.findMany.mockResolvedValue([
      // Before the interval start but inside the first bucket.
      lifecycle({ createdAt: new Date('2026-06-02T01:00:00Z') }),
      lifecycle({ createdAt: new Date('2026-06-02T12:00:00Z') }),
    ]);
    const rows = await h.service.shipments({
      from: '2026-06-02T06:00:00Z',
      to: '2026-06-03T00:00:00Z',
      bucket: 'day',
    });
    expect(rows[0]?.created).toBe(1);
  });

  it('supports week and month buckets', async () => {
    const h = harness();
    const weekly = await h.service.shipments({
      from: '2026-06-01T00:00:00Z',
      to: '2026-06-20T00:00:00Z',
      bucket: 'week',
    });
    expect(weekly.length).toBeGreaterThanOrEqual(3);
    const monthly = await h.service.shipments({
      from: '2026-05-15T00:00:00Z',
      to: '2026-07-10T00:00:00Z',
      bucket: 'month',
    });
    expect(monthly).toHaveLength(3);
  });
});

describe('AnalyticsService.couriers', () => {
  const COURIER = 'courier-1';

  function courierRow() {
    return {
      id: COURIER,
      employeeCode: 'ORB-C-AAA111',
      user: { firstName: 'Demo', lastName: 'Courier' },
    };
  }

  it('returns an empty array when no courier exists', async () => {
    const h = harness();
    await expect(h.service.couriers({ from: FROM, to: TO })).resolves.toEqual([]);
  });

  it('exposes exactly the declared courier metric fields', async () => {
    const h = harness();
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    const rows = await h.service.couriers({ from: FROM, to: TO });
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      [
        'activeCount',
        'assignedCount',
        'averageDeliveryMinutes',
        'deliveredCount',
        'deliveryFailedCount',
        'employeeCode',
        'firstName',
        'id',
        'lastName',
      ].sort(),
    );
  });

  it('counts assignments, deliveries, and active assignments by interval rules', async () => {
    const h = harness();
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    h.prisma.assignment.findMany.mockResolvedValue([
      {
        courierId: COURIER,
        shipmentId: 'ship-1',
        assignedAt: new Date('2026-06-05T00:00:00Z'),
        endedAt: new Date('2026-06-06T00:00:00Z'),
        endReason: 'DELIVERED',
      },
      {
        courierId: COURIER,
        shipmentId: 'ship-2',
        assignedAt: new Date('2026-06-10T00:00:00Z'),
        endedAt: null,
        endReason: null,
      },
      // Another courier's assignment is ignored.
      {
        courierId: 'other',
        shipmentId: 'ship-3',
        assignedAt: new Date('2026-06-11T00:00:00Z'),
        endedAt: null,
        endReason: null,
      },
    ]);
    h.prisma.shipment.findMany.mockResolvedValue([
      {
        id: 'ship-1',
        pickedUpAt: new Date('2026-06-05T10:00:00Z'),
        deliveredAt: new Date('2026-06-06T00:00:00Z'),
      },
    ]);

    const rows = await h.service.couriers({ from: FROM, to: TO });
    const row = rows[0];
    expect(row?.assignedCount).toBe(2);
    expect(row?.deliveredCount).toBe(1);
    expect(row?.activeCount).toBe(1);
    // 14 hours from pickup to delivery = 840 minutes.
    expect(row?.averageDeliveryMinutes).toBe(840);
  });

  it('returns null average when no duration sample qualifies', async () => {
    const h = harness();
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    h.prisma.assignment.findMany.mockResolvedValue([
      {
        courierId: COURIER,
        shipmentId: 'ship-1',
        assignedAt: new Date('2026-06-05T00:00:00Z'),
        endedAt: new Date('2026-06-06T00:00:00Z'),
        endReason: 'DELIVERED',
      },
    ]);
    // No pickedUpAt, so the sample is skipped.
    h.prisma.shipment.findMany.mockResolvedValue([
      { id: 'ship-1', pickedUpAt: null, deliveredAt: new Date('2026-06-06T00:00:00Z') },
    ]);
    const rows = await h.service.couriers({ from: FROM, to: TO });
    expect(rows[0]?.averageDeliveryMinutes).toBeNull();
  });

  it('credits a failure event only inside the courier assignment window', async () => {
    const h = harness();
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    h.prisma.assignment.findMany.mockResolvedValue([
      {
        courierId: COURIER,
        shipmentId: 'ship-1',
        assignedAt: new Date('2026-06-05T00:00:00Z'),
        endedAt: new Date('2026-06-07T00:00:00Z'),
        endReason: 'REASSIGNED',
      },
    ]);
    h.prisma.deliveryEvent.findMany.mockResolvedValue([
      // Inside the window.
      { shipmentId: 'ship-1', occurredAt: new Date('2026-06-06T00:00:00Z') },
      // After the assignment ended.
      { shipmentId: 'ship-1', occurredAt: new Date('2026-06-08T00:00:00Z') },
      // Before the assignment started.
      { shipmentId: 'ship-1', occurredAt: new Date('2026-06-04T00:00:00Z') },
      // Outside the analytics interval.
      { shipmentId: 'ship-1', occurredAt: new Date('2026-05-01T00:00:00Z') },
    ]);
    const rows = await h.service.couriers({ from: FROM, to: TO });
    expect(rows[0]?.deliveryFailedCount).toBe(1);
  });

  it('orders couriers by employee code then id', async () => {
    const h = harness();
    h.prisma.courier.findMany.mockResolvedValue([courierRow()]);
    await h.service.couriers({ from: FROM, to: TO });
    const args = h.prisma.courier.findMany.mock.calls[0]?.[0] as {
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.orderBy).toEqual([{ employeeCode: 'asc' }, { id: 'asc' }]);
  });
});
