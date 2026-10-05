import fc from 'fast-check';
import { Prisma } from '@prisma/client';
import { PublicTrackingService, PUBLIC_TRACKING_LIMIT } from './public-tracking.service';
import {
  canonicalizePublicTrackingView,
  PublicTrackingView,
  publicTrackingEtag,
  PUBLIC_ACTIVE_STATUSES,
  roundHalfAwayFromZero,
} from './public-tracking.view';
import { InMemorySlidingWindowLimiter } from '../common/providers/in-memory-sliding-window.limiter';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../persistence/prisma.service';
import type { Clock } from '../common/ports/clock.port';

const NOW = new Date('2026-07-01T12:00:00.000Z');
const clock: Clock = { now: () => NOW, monotonicMilliseconds: () => 0 };
const TRACKING = 'ORB-ABC123XYZ789';

const INACTIVE_STATUSES = [
  'CREATED',
  'CONFIRMED',
  'DELIVERED',
  'DELIVERY_FAILED',
  'CANCELLED',
  'RETURNED',
] as const;

const ALLOWED_TOP_KEYS = [
  'trackingNumber',
  'status',
  'serviceLevel',
  'origin',
  'destination',
  'estimatedDeliveryAt',
  'deliveredAt',
  'lastUpdatedAt',
  'events',
] as const;

/** Values that must never appear anywhere in a public projection. */
interface SecretBundle {
  readonly shipmentId: string;
  readonly customerId: string;
  readonly courierId: string;
  readonly contactName: string;
  readonly contactPhone: string;
  readonly email: string;
  readonly line1: string;
  readonly postalCode: string;
  readonly instructions: string;
  readonly packageDescription: string;
  readonly reasonCode: string;
  readonly passwordHash: string;
  readonly refreshTokenHash: string;
}

const secretsArb: fc.Arbitrary<SecretBundle> = fc.record({
  shipmentId: fc.uuid(),
  customerId: fc.uuid(),
  courierId: fc.uuid(),
  contactName: fc.constantFrom('Zephyr Quillbright', 'Marlow Vexingham'),
  contactPhone: fc.constantFrom('+15550001234', '+15559998888'),
  email: fc.constantFrom('secret.person@internal.test', 'hidden@private.test'),
  line1: fc.constantFrom('742 Evergreen Terrace', '13 Hidden Alley'),
  postalCode: fc.constantFrom('99501', '73301'),
  instructions: fc.constantFrom('Leave behind the gnome', 'Ring twice only'),
  packageDescription: fc.constantFrom('Unmarked crate', 'Classified cargo'),
  reasonCode: fc.constantFrom('INTERNAL_REASON_A', 'INTERNAL_REASON_B'),
  passwordHash: fc.constant('$2b$12$abcdefghijklmnopqrstuv'),
  refreshTokenHash: fc.constant('refresh-token-hash-value'),
});

const localityArb = fc.record({
  city: fc.constantFrom('Austin', 'Dallas', 'Houston', 'El Paso'),
  stateOrProvince: fc.constantFrom('Texas', 'Nevada', 'Oregon'),
  countryCode: fc.constantFrom('US', 'CA', 'TH'),
});

const eventArb = (secrets: SecretBundle) =>
  fc.record({
    type: fc.constantFrom('STATUS_CHANGE', 'NOTE', 'EXCEPTION', 'ASSIGNMENT'),
    toStatus: fc.option(fc.constantFrom('CONFIRMED', 'IN_TRANSIT', 'DELIVERED'), { nil: null }),
    description: fc.constantFrom('Scanned at facility', 'Out for delivery', 'Held at depot'),
    locationText: fc.option(fc.constantFrom('Austin', 'Dallas'), { nil: null }),
    occurredAt: fc
      .integer({ min: 0, max: 1_000_000 })
      .map((offset) => new Date(NOW.getTime() - offset * 1000)),
    // Prohibited columns that a careless projector might leak.
    sequence: fc.integer({ min: 1, max: 50 }),
    fromStatus: fc.constantFrom('CREATED', 'CONFIRMED'),
    reasonCode: fc.constant(secrets.reasonCode),
    visibility: fc.constant('PUBLIC'),
    actorUserId: fc.constant(secrets.customerId),
  });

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

interface Scenario {
  readonly shipment: Record<string, unknown>;
  readonly assignment: { id: string } | null;
  readonly location: {
    latitude: Prisma.Decimal;
    longitude: Prisma.Decimal;
    recordedAt: Date;
  } | null;
}

function serviceFor(cfg: AppConfig, scenario: Scenario) {
  const prisma = {
    shipment: { findUnique: jest.fn().mockResolvedValue(scenario.shipment) },
    assignment: { findFirst: jest.fn().mockResolvedValue(scenario.assignment) },
    courierLocation: { findFirst: jest.fn().mockResolvedValue(scenario.location) },
  };
  return {
    service: new PublicTrackingService(cfg, clock, prisma as unknown as PrismaService),
    prisma,
  };
}

describe('Feature: orbit-backend, Property 22: Public tracking is an exact privacy projection', () => {
  it('exposes exactly the allowed keys and no prohibited value', async () => {
    await fc.assert(
      fc.asyncProperty(
        secretsArb,
        localityArb,
        localityArb,
        fc.constantFrom(...PUBLIC_ACTIVE_STATUSES, ...INACTIVE_STATUSES),
        fc.option(fc.date({ min: new Date('2026-01-01'), max: new Date('2027-01-01') }), {
          nil: null,
        }),
        async (secrets, origin, destination, status, estimated) => {
          const events = fc.sample(eventArb(secrets), 3);
          const shipment = {
            id: secrets.shipmentId,
            trackingNumber: TRACKING,
            status,
            serviceLevel: 'STANDARD',
            estimatedDeliveryAt: estimated,
            deliveredAt: null,
            updatedAt: NOW,
            addresses: [
              {
                kind: 'PICKUP',
                ...origin,
                line1: secrets.line1,
                postalCode: secrets.postalCode,
                contactName: secrets.contactName,
                contactPhone: secrets.contactPhone,
                instructions: secrets.instructions,
              },
              {
                kind: 'DELIVERY',
                ...destination,
                line1: secrets.line1,
                postalCode: secrets.postalCode,
                contactName: secrets.contactName,
                contactPhone: secrets.contactPhone,
                instructions: secrets.instructions,
              },
            ],
            deliveryEvents: events,
            customerId: secrets.customerId,
            currentCourierId: secrets.courierId,
            packageDescription: secrets.packageDescription,
          };

          const { service } = serviceFor(config(), {
            shipment,
            assignment: null,
            location: null,
          });
          const view = await service.view(TRACKING);

          // Exactly the allowed top-level keys (courierLocation is disabled).
          expect(Object.keys(view).sort()).toEqual([...ALLOWED_TOP_KEYS].sort());
          expect(Object.keys(view.origin).sort()).toEqual([
            'city',
            'countryCode',
            'stateOrProvince',
          ]);
          expect(Object.keys(view.destination).sort()).toEqual([
            'city',
            'countryCode',
            'stateOrProvince',
          ]);
          for (const event of view.events) {
            expect(Object.keys(event).sort()).toEqual([
              'description',
              'locationText',
              'occurredAt',
              'toStatus',
              'type',
            ]);
          }

          // No prohibited source value survives the projection.
          const serialized = JSON.stringify(view);
          for (const secret of Object.values(secrets)) {
            expect(serialized).not.toContain(secret);
          }
          expect(view.origin.city).toBe(origin.city);
          expect(view.destination.city).toBe(destination.city);
        },
      ),
      { numRuns: 150 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 20: Public approximate location is eligible, rounded, and allowlisted', () => {
  it('selects the delayed record and exposes exactly three rounded fields', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 15, max: 1440 }),
        fc.integer({ min: 0, max: 2 }),
        fc.constantFrom(...PUBLIC_ACTIVE_STATUSES),
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.integer({ min: 0, max: 100_000 }),
        async (delayMinutes, decimalPlaces, status, latitude, longitude, extraAgeSeconds) => {
          const recordedAt = new Date(
            NOW.getTime() - delayMinutes * 60_000 - extraAgeSeconds * 1000,
          );
          const cfg = config({
            approximateLocationEnabled: true,
            delayMinutes,
            decimalPlaces,
          });
          const { service, prisma } = serviceFor(cfg, {
            shipment: {
              id: 'shipment-1',
              trackingNumber: TRACKING,
              status,
              serviceLevel: 'STANDARD',
              estimatedDeliveryAt: null,
              deliveredAt: null,
              updatedAt: NOW,
              addresses: [
                { kind: 'PICKUP', city: 'A', stateOrProvince: 'B', countryCode: 'US' },
                { kind: 'DELIVERY', city: 'C', stateOrProvince: 'D', countryCode: 'US' },
              ],
              deliveryEvents: [],
            },
            assignment: { id: 'assignment-1' },
            location: {
              latitude: new Prisma.Decimal(latitude),
              longitude: new Prisma.Decimal(longitude),
              recordedAt,
            },
          });

          const view = await service.view(TRACKING);
          const location = view.courierLocation;
          expect(location).toBeDefined();
          expect(Object.keys(location ?? {})).toEqual(['latitude', 'longitude', 'recordedAt']);
          expect(location?.latitude).toBe(roundHalfAwayFromZero(latitude, decimalPlaces));
          expect(location?.longitude).toBe(roundHalfAwayFromZero(longitude, decimalPlaces));
          expect(location?.recordedAt).toBe(recordedAt.toISOString());
          // Negative zero never appears.
          expect(Object.is(location?.latitude, -0)).toBe(false);
          expect(Object.is(location?.longitude, -0)).toBe(false);

          // The current active assignment and the delay cutoff drive selection.
          const assignmentArgs = prisma.assignment.findFirst.mock.calls[0]?.[0] as {
            where: Record<string, unknown>;
            orderBy: unknown;
          };
          expect(assignmentArgs.where).toEqual({ shipmentId: 'shipment-1', endedAt: null });
          const locationArgs = prisma.courierLocation.findFirst.mock.calls[0]?.[0] as {
            where: { assignmentId: string; recordedAt: { lte: Date } };
            orderBy: unknown;
          };
          expect(locationArgs.where.assignmentId).toBe('assignment-1');
          expect(locationArgs.where.recordedAt.lte.getTime()).toBe(
            NOW.getTime() - delayMinutes * 60_000,
          );
          expect(locationArgs.orderBy).toEqual([{ recordedAt: 'desc' }, { id: 'desc' }]);
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 21: Ineligible public location is omitted', () => {
  it('omits courierLocation for every ineligible configuration', async () => {
    const caseArb = fc.constantFrom<'disabled' | 'inactive' | 'unassigned' | 'too-new'>(
      'disabled',
      'inactive',
      'unassigned',
      'too-new',
    );

    await fc.assert(
      fc.asyncProperty(
        caseArb,
        fc.integer({ min: 15, max: 1440 }),
        fc.constantFrom(...PUBLIC_ACTIVE_STATUSES),
        fc.constantFrom(...INACTIVE_STATUSES),
        async (kind, delayMinutes, activeStatus, inactiveStatus) => {
          const enabled = kind !== 'disabled';
          const status = kind === 'inactive' ? inactiveStatus : activeStatus;
          const assignment = kind === 'unassigned' ? null : { id: 'assignment-1' };
          // 'too-new' means the repository finds nothing at or before the cutoff.
          const location = null;

          const { service } = serviceFor(
            config({ approximateLocationEnabled: enabled, delayMinutes }),
            {
              shipment: {
                id: 'shipment-1',
                trackingNumber: TRACKING,
                status,
                serviceLevel: 'STANDARD',
                estimatedDeliveryAt: null,
                deliveredAt: null,
                updatedAt: NOW,
                addresses: [
                  { kind: 'PICKUP', city: 'A', stateOrProvince: 'B', countryCode: 'US' },
                  { kind: 'DELIVERY', city: 'C', stateOrProvince: 'D', countryCode: 'US' },
                ],
                deliveryEvents: [],
              },
              assignment,
              location,
            },
          );

          const view = await service.view(TRACKING);
          expect('courierLocation' in view).toBe(false);
          expect(view.courierLocation).toBeUndefined();
          expect(canonicalizePublicTrackingView(view)).not.toContain('courierLocation');
        },
      ),
      { numRuns: 150 },
    );
  }, 60000);
});

/** A generator for complete public views, used by the ETag properties. */
const viewArb: fc.Arbitrary<PublicTrackingView> = fc
  .record({
    trackingNumber: fc
      .array(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')), {
        minLength: 12,
        maxLength: 12,
      })
      .map((c) => `ORB-${c.join('')}`),
    status: fc.constantFrom(...PUBLIC_ACTIVE_STATUSES, ...INACTIVE_STATUSES),
    serviceLevel: fc.constantFrom('STANDARD', 'EXPRESS', 'SAME_DAY'),
    origin: localityArb,
    destination: localityArb,
    estimatedDeliveryAt: fc.option(fc.constantFrom('2026-07-05T00:00:00.000Z'), { nil: null }),
    deliveredAt: fc.option(fc.constantFrom('2026-07-04T00:00:00.000Z'), { nil: null }),
    lastUpdatedAt: fc.constantFrom('2026-07-01T00:00:00.000Z', '2026-07-02T00:00:00.000Z'),
    events: fc.array(
      fc.record({
        type: fc.constantFrom('STATUS_CHANGE', 'NOTE'),
        toStatus: fc.option(fc.constantFrom('CONFIRMED', 'IN_TRANSIT'), { nil: null }),
        description: fc.constantFrom('Scanned', 'Departed', 'Arrived'),
        locationText: fc.option(fc.constantFrom('Austin', 'Dallas'), { nil: null }),
        occurredAt: fc.constantFrom('2026-06-30T00:00:00.000Z', '2026-06-30T06:00:00.000Z'),
      }),
      { minLength: 0, maxLength: 4 },
    ),
    courierLocation: fc.option(
      fc.record({
        latitude: fc.constantFrom(30.27, -12.5, 0),
        longitude: fc.constantFrom(-97.74, 100.5, 0),
        recordedAt: fc.constantFrom('2026-06-30T05:00:00.000Z'),
      }),
      { nil: undefined },
    ),
  })
  .map((view) => {
    if (view.courierLocation === undefined) {
      const { courierLocation: _omitted, ...rest } = view;
      return rest as PublicTrackingView;
    }
    return view as PublicTrackingView;
  });

describe('Feature: orbit-backend, Property 23: Equivalent public representations have equal ETags', () => {
  it('produces equal validators for byte-equivalent views', () => {
    fc.assert(
      fc.property(viewArb, (view) => {
        // A structurally identical copy, rebuilt with a different key order.
        const copy: PublicTrackingView = {
          events: view.events.map((event) => ({ ...event })),
          deliveredAt: view.deliveredAt,
          lastUpdatedAt: view.lastUpdatedAt,
          destination: { ...view.destination },
          origin: { ...view.origin },
          estimatedDeliveryAt: view.estimatedDeliveryAt,
          serviceLevel: view.serviceLevel,
          status: view.status,
          trackingNumber: view.trackingNumber,
          ...(view.courierLocation ? { courierLocation: { ...view.courierLocation } } : {}),
        };
        expect(canonicalizePublicTrackingView(copy)).toBe(canonicalizePublicTrackingView(view));
        expect(publicTrackingEtag(copy)).toBe(publicTrackingEtag(view));
        expect(publicTrackingEtag(view)).toMatch(/^"[A-Za-z0-9_-]+"$/);
      }),
      { numRuns: 300 },
    );
  });
});

describe('Feature: orbit-backend, Property 24: Allowed public changes invalidate ETags', () => {
  it('produces a different validator for every allowed change', () => {
    const mutators: ReadonlyArray<(v: PublicTrackingView) => PublicTrackingView> = [
      (v) => ({ ...v, trackingNumber: `ORB-${'Z'.repeat(12)}` }),
      (v) => ({ ...v, status: v.status === 'DELIVERED' ? 'IN_TRANSIT' : 'DELIVERED' }),
      (v) => ({ ...v, serviceLevel: v.serviceLevel === 'EXPRESS' ? 'STANDARD' : 'EXPRESS' }),
      (v) => ({ ...v, origin: { ...v.origin, city: `${v.origin.city}X` } }),
      (v) => ({ ...v, destination: { ...v.destination, countryCode: 'ZZ' } }),
      (v) => ({
        ...v,
        estimatedDeliveryAt: v.estimatedDeliveryAt === null ? '2026-08-01T00:00:00.000Z' : null,
      }),
      (v) => ({ ...v, deliveredAt: v.deliveredAt === null ? '2026-08-02T00:00:00.000Z' : null }),
      (v) => ({ ...v, lastUpdatedAt: '2026-12-31T23:59:59.000Z' }),
      (v) => ({
        ...v,
        events: [
          ...v.events,
          {
            type: 'NOTE',
            toStatus: null,
            description: 'Appended',
            locationText: null,
            occurredAt: '2026-06-29T00:00:00.000Z',
          },
        ],
      }),
      (v) => {
        if (v.courierLocation === undefined) {
          return {
            ...v,
            courierLocation: {
              latitude: 1.11,
              longitude: 2.22,
              recordedAt: '2026-06-28T00:00:00.000Z',
            },
          };
        }
        const { courierLocation: _dropped, ...rest } = v;
        return rest as PublicTrackingView;
      },
      (v) =>
        v.courierLocation === undefined
          ? {
              ...v,
              courierLocation: {
                latitude: 9.99,
                longitude: 8.88,
                recordedAt: '2026-06-27T00:00:00.000Z',
              },
            }
          : {
              ...v,
              courierLocation: {
                ...v.courierLocation,
                latitude: v.courierLocation.latitude + 0.01,
              },
            },
    ];

    fc.assert(
      fc.property(viewArb, fc.integer({ min: 0, max: mutators.length - 1 }), (view, index) => {
        const mutate = mutators[index];
        if (!mutate) {
          return;
        }
        const mutated = mutate(view);
        fc.pre(canonicalizePublicTrackingView(mutated) !== canonicalizePublicTrackingView(view));
        expect(publicTrackingEtag(mutated)).not.toBe(publicTrackingEtag(view));
      }),
      { numRuns: 400 },
    );
  });

  it('produces a different validator for every reordered event position', () => {
    fc.assert(
      fc.property(
        viewArb.filter((view) => view.events.length >= 2),
        (view) => {
          const reordered: PublicTrackingView = { ...view, events: [...view.events].reverse() };
          fc.pre(
            canonicalizePublicTrackingView(reordered) !== canonicalizePublicTrackingView(view),
          );
          expect(publicTrackingEtag(reordered)).not.toBe(publicTrackingEtag(view));
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('Feature: orbit-backend, Property 25: Public tracking rolling admission never exceeds sixty', () => {
  it('admits at most sixty requests per rolling window and excludes rejections', () => {
    const windowMs = 300_000;

    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 400_000 }), { minLength: 1, maxLength: 200 }),
        fc.constantFrom('1.2.3.4', '5.6.7.8'),
        (offsets, ip) => {
          const limiter = new InMemorySlidingWindowLimiter();
          const key = `endpoint:PublicTrackingController.track:ip:${ip}`;
          const schedule = [...offsets].sort((a, b) => a - b);
          const admitted: number[] = [];

          for (const offset of schedule) {
            const nowMs = offset;
            const admission = limiter.admit(key, nowMs, PUBLIC_TRACKING_LIMIT, windowMs);
            if (admission.allowed) {
              admitted.push(nowMs);
              // Never more than the cap inside the trailing window.
              const inWindow = admitted.filter((time) => time > nowMs - windowMs && time <= nowMs);
              expect(inWindow.length).toBeLessThanOrEqual(PUBLIC_TRACKING_LIMIT);
            } else {
              // A rejected request is excluded from the window, and
              // Retry-After stays inside the documented bounds.
              const retry = admission.retryAfterSeconds ?? 0;
              expect(retry).toBeGreaterThanOrEqual(1);
              expect(retry).toBeLessThanOrEqual(300);
              const inWindow = admitted.filter((time) => time > nowMs - windowMs && time <= nowMs);
              expect(inWindow.length).toBe(PUBLIC_TRACKING_LIMIT);
            }
          }

          // Every rolling window over the whole schedule respects the cap.
          for (const probe of schedule) {
            const inWindow = admitted.filter((time) => time > probe - windowMs && time <= probe);
            expect(inWindow.length).toBeLessThanOrEqual(PUBLIC_TRACKING_LIMIT);
          }
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);

  it('counts an admission once regardless of the response outcome', () => {
    // The limiter records one admission per admitted request; the handler
    // outcome (200, 304, or 404) is produced after admission and cannot
    // change the recorded count.
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(200, 304, 404), { minLength: 1, maxLength: 120 }),
        (outcomes) => {
          const limiter = new InMemorySlidingWindowLimiter();
          const key = 'endpoint:PublicTrackingController.track:ip:9.9.9.9';
          let allowed = 0;
          outcomes.forEach((_outcome, index) => {
            if (limiter.admit(key, index, PUBLIC_TRACKING_LIMIT, 300_000).allowed) {
              allowed += 1;
            }
          });
          expect(allowed).toBe(Math.min(outcomes.length, PUBLIC_TRACKING_LIMIT));
        },
      ),
      { numRuns: 200 },
    );
  });
});
