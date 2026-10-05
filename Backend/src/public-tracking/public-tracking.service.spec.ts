import { Prisma } from '@prisma/client';
import { PublicTrackingService } from './public-tracking.service';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../persistence/prisma.service';
import type { Clock } from '../common/ports/clock.port';

const NOW = new Date('2026-07-01T12:00:00.000Z');
const clock: Clock = { now: () => NOW, monotonicMilliseconds: () => 0 };
const TRACKING = 'ORB-ABC123XYZ789';

function config(overrides: Partial<AppConfig['publicTracking']> = {}): AppConfig {
  return {
    publicTracking: {
      baseUrl: 'https://track.orbit.test',
      approximateLocationEnabled: false,
      delayMinutes: 15,
      decimalPlaces: 2,
      ...overrides,
    },
  } as unknown as AppConfig;
}

function shipmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'shipment-1',
    trackingNumber: TRACKING,
    status: 'IN_TRANSIT',
    serviceLevel: 'STANDARD',
    estimatedDeliveryAt: null,
    deliveredAt: null,
    updatedAt: new Date('2026-07-01T00:00:00.000Z'),
    addresses: [
      { kind: 'PICKUP', city: 'Austin', stateOrProvince: 'Texas', countryCode: 'US' },
      { kind: 'DELIVERY', city: 'Dallas', stateOrProvince: 'Texas', countryCode: 'US' },
    ],
    deliveryEvents: [
      {
        type: 'STATUS_CHANGE',
        toStatus: 'CONFIRMED',
        description: 'Confirmed',
        locationText: null,
        occurredAt: new Date('2026-06-30T00:00:00.000Z'),
      },
    ],
    ...overrides,
  };
}

function harness(cfg: AppConfig = config()) {
  const prisma = {
    shipment: { findUnique: jest.fn().mockResolvedValue(null) },
    assignment: { findFirst: jest.fn().mockResolvedValue(null) },
    courierLocation: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const service = new PublicTrackingService(cfg, clock, prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('PublicTrackingService.view projection', () => {
  it('returns exactly the allowed top-level keys', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.view(TRACKING);
    expect(Object.keys(view).sort()).toEqual(
      [
        'deliveredAt',
        'destination',
        'estimatedDeliveryAt',
        'events',
        'lastUpdatedAt',
        'origin',
        'serviceLevel',
        'status',
        'trackingNumber',
      ].sort(),
    );
  });

  it('limits origin and destination to the three locality fields', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.view(TRACKING);
    expect(Object.keys(view.origin).sort()).toEqual(['city', 'countryCode', 'stateOrProvince']);
    expect(view.origin.city).toBe('Austin');
    expect(view.destination.city).toBe('Dallas');
  });

  it('sets lastUpdatedAt from updatedAt and preserves nullable timestamps', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.view(TRACKING);
    expect(view.lastUpdatedAt).toBe('2026-07-01T00:00:00.000Z');
    expect(view.estimatedDeliveryAt).toBeNull();
    expect(view.deliveredAt).toBeNull();
  });

  it('serializes present timestamps as ISO strings', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(
      shipmentRow({
        estimatedDeliveryAt: new Date('2026-07-05T00:00:00.000Z'),
        deliveredAt: new Date('2026-07-04T00:00:00.000Z'),
      }),
    );
    const view = await h.service.view(TRACKING);
    expect(view.estimatedDeliveryAt).toBe('2026-07-05T00:00:00.000Z');
    expect(view.deliveredAt).toBe('2026-07-04T00:00:00.000Z');
  });

  it('selects only PUBLIC events ordered by sequence ascending', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    await h.service.view(TRACKING);
    const args = h.prisma.shipment.findUnique.mock.calls[0]?.[0] as {
      select: { deliveryEvents: { where: unknown; orderBy: unknown; select: object } };
    };
    expect(args.select.deliveryEvents.where).toEqual({ visibility: 'PUBLIC' });
    expect(args.select.deliveryEvents.orderBy).toEqual({ sequence: 'asc' });
    expect(Object.keys(args.select.deliveryEvents.select).sort()).toEqual([
      'description',
      'locationText',
      'occurredAt',
      'toStatus',
      'type',
    ]);
  });

  it('limits each event to the five allowed fields', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.view(TRACKING);
    expect(Object.keys(view.events[0] ?? {}).sort()).toEqual([
      'description',
      'locationText',
      'occurredAt',
      'toStatus',
      'type',
    ]);
  });

  it('exposes no identifier, contact value, street line, or package field', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const serialized = JSON.stringify(await h.service.view(TRACKING));
    for (const forbidden of [
      'shipment-1',
      'sequence',
      'fromStatus',
      'reasonCode',
      'visibility',
      'actorUserId',
      'customerId',
      'courierId',
      'line1',
      'postalCode',
      'contactName',
      'contactPhone',
      'weightGrams',
      'declaredValue',
      'accuracy',
      'heading',
      'speed',
      'receivedAt',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('never selects a prohibited column', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    await h.service.view(TRACKING);
    const args = h.prisma.shipment.findUnique.mock.calls[0]?.[0] as { select: object };
    const selected = JSON.stringify(args.select);
    expect(selected).not.toContain('customerId');
    expect(selected).not.toContain('packageDescription');
    expect(selected).not.toContain('line1');
    expect(selected).not.toContain('postalCode');
    expect(selected).not.toContain('currentCourier');
  });
});

describe('PublicTrackingService.view uniform failure', () => {
  it.each([
    ['lowercase', 'orb-abc123xyz789'],
    ['short', 'ORB-ABC'],
    ['long', 'ORB-ABC123XYZ7890'],
    ['wrong prefix', 'XRB-ABC123XYZ789'],
    ['empty', ''],
    ['sql-ish', "ORB-' OR 1=1--"],
    ['with space', 'ORB-ABC123XYZ78 '],
  ])('404s a %s tracking number without querying', async (_label, value) => {
    const h = harness();
    await expect(h.service.view(value)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Tracking resource not found',
    });
    expect(h.prisma.shipment.findUnique).not.toHaveBeenCalled();
  });

  it('404s an unknown tracking number with the identical error', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(null);
    await expect(h.service.view('ORB-ZZZZZZZZZZZZ')).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Tracking resource not found',
    });
  });

  it('404s when a locality is missing', async () => {
    const h = harness();
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow({ addresses: [] }));
    await expect(h.service.view(TRACKING)).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});

describe('PublicTrackingService approximate location', () => {
  function locationRow(lat: number, lng: number, recordedAt: string) {
    return {
      latitude: new Prisma.Decimal(lat),
      longitude: new Prisma.Decimal(lng),
      recordedAt: new Date(recordedAt),
    };
  }

  it('omits courierLocation when the feature is disabled', async () => {
    const h = harness(config({ approximateLocationEnabled: false }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    const view = await h.service.view(TRACKING);
    expect('courierLocation' in view).toBe(false);
    expect(h.prisma.assignment.findFirst).not.toHaveBeenCalled();
  });

  it.each(['CREATED', 'CONFIRMED', 'DELIVERED', 'CANCELLED', 'RETURNED', 'DELIVERY_FAILED'])(
    'omits courierLocation for inactive status %s',
    async (status) => {
      const h = harness(config({ approximateLocationEnabled: true }));
      h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow({ status }));
      const view = await h.service.view(TRACKING);
      expect('courierLocation' in view).toBe(false);
      expect(h.prisma.assignment.findFirst).not.toHaveBeenCalled();
    },
  );

  it('omits courierLocation when there is no active assignment', async () => {
    const h = harness(config({ approximateLocationEnabled: true }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue(null);
    const view = await h.service.view(TRACKING);
    expect('courierLocation' in view).toBe(false);
    expect(h.prisma.courierLocation.findFirst).not.toHaveBeenCalled();
  });

  it('omits courierLocation when no record is old enough', async () => {
    const h = harness(config({ approximateLocationEnabled: true }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(null);
    const view = await h.service.view(TRACKING);
    expect('courierLocation' in view).toBe(false);
  });

  it('applies the delay cutoff and the recordedAt/id ordering', async () => {
    const h = harness(config({ approximateLocationEnabled: true, delayMinutes: 30 }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(
      locationRow(30.267153, -97.743061, '2026-07-01T11:00:00.000Z'),
    );
    await h.service.view(TRACKING);
    const args = h.prisma.courierLocation.findFirst.mock.calls[0]?.[0] as {
      where: { assignmentId: string; recordedAt: { lte: Date } };
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where.assignmentId).toBe('assignment-1');
    expect(args.where.recordedAt.lte.toISOString()).toBe('2026-07-01T11:30:00.000Z');
    expect(args.orderBy).toEqual([{ recordedAt: 'desc' }, { id: 'desc' }]);
  });

  it('uses the newest active assignment', async () => {
    const h = harness(config({ approximateLocationEnabled: true }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(
      locationRow(1, 1, '2026-07-01T10:00:00.000Z'),
    );
    await h.service.view(TRACKING);
    const args = h.prisma.assignment.findFirst.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: Array<Record<string, unknown>>;
    };
    expect(args.where).toEqual({ shipmentId: 'shipment-1', endedAt: null });
    expect(args.orderBy).toEqual([{ assignedAt: 'desc' }, { id: 'desc' }]);
  });

  it('exposes exactly rounded latitude, longitude, and source recordedAt', async () => {
    const h = harness(config({ approximateLocationEnabled: true, decimalPlaces: 2 }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(
      locationRow(30.267153, -97.743061, '2026-07-01T11:00:00.000Z'),
    );
    const view = await h.service.view(TRACKING);
    expect(view.courierLocation).toEqual({
      latitude: 30.27,
      longitude: -97.74,
      recordedAt: '2026-07-01T11:00:00.000Z',
    });
    expect(Object.keys(view.courierLocation ?? {})).toEqual([
      'latitude',
      'longitude',
      'recordedAt',
    ]);
  });

  it('honours zero decimal places and normalizes negative zero', async () => {
    const h = harness(config({ approximateLocationEnabled: true, decimalPlaces: 0 }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(
      locationRow(-0.4, 0.4, '2026-07-01T11:00:00.000Z'),
    );
    const view = await h.service.view(TRACKING);
    expect(view.courierLocation?.latitude).toBe(0);
    expect(view.courierLocation?.longitude).toBe(0);
    expect(Object.is(view.courierLocation?.latitude, -0)).toBe(false);
    const serialized = JSON.stringify({
      latitude: view.courierLocation?.latitude,
      longitude: view.courierLocation?.longitude,
    });
    expect(serialized).toBe('{"latitude":0,"longitude":0}');
  });

  it('produces equal data for two coordinates that round the same', async () => {
    const cfg = config({ approximateLocationEnabled: true, decimalPlaces: 2 });
    const results = [];
    for (const lat of [30.2671, 30.26714]) {
      const h = harness(cfg);
      h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
      h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
      h.prisma.courierLocation.findFirst.mockResolvedValue(
        locationRow(lat, -97.743, '2026-07-01T11:00:00.000Z'),
      );
      results.push((await h.service.view(TRACKING)).courierLocation);
    }
    expect(results[0]).toEqual(results[1]);
  });

  it('selects no accuracy, heading, speed, receivedAt, or courier identity', async () => {
    const h = harness(config({ approximateLocationEnabled: true }));
    h.prisma.shipment.findUnique.mockResolvedValue(shipmentRow());
    h.prisma.assignment.findFirst.mockResolvedValue({ id: 'assignment-1' });
    h.prisma.courierLocation.findFirst.mockResolvedValue(
      locationRow(1, 1, '2026-07-01T10:00:00.000Z'),
    );
    await h.service.view(TRACKING);
    const selected = JSON.stringify(
      (h.prisma.courierLocation.findFirst.mock.calls[0]?.[0] as { select: object }).select,
    );
    for (const forbidden of ['accuracy', 'heading', 'speed', 'receivedAt', 'courierId', 'id']) {
      expect(selected).not.toContain(forbidden);
    }
  });
});
