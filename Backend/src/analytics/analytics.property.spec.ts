import fc from 'fast-check';
import { Prisma } from '@prisma/client';
import { AnalyticsService } from './analytics.service';
import {
  AnalyticsStatus,
  BUCKET_FIELD_FOR_STATUS,
  MAX_INTERVAL_DAYS,
  resolveAnalyticsQuery,
  roundHalfUpHundredth,
  STATUS_TIMESTAMP_FIELD,
  withinInterval,
} from './dto/analytics.dto';
import { generateBuckets, localParts, nextBucketStart } from './bucket.util';
import type { PrismaService } from '../persistence/prisma.service';
import type { Clock } from '../common/ports/clock.port';

const RECEIVED = new Date('2026-07-01T00:00:00.000Z');
const clock: Clock = { now: () => RECEIVED, monotonicMilliseconds: () => 0 };
const DAY_MS = 24 * 60 * 60 * 1000;

const ALL_STATUSES = Object.keys(STATUS_TIMESTAMP_FIELD) as AnalyticsStatus[];
const TIMEZONES = [
  'UTC',
  'Asia/Bangkok',
  'America/Chicago',
  'Europe/Berlin',
  'Australia/Sydney',
  'America/St_Johns',
] as const;
const BUCKETS = ['day', 'week', 'month'] as const;

/** A generated lifecycle row carrying an independent reference copy. */
interface LifecycleSample {
  readonly createdAt: Date | null;
  readonly confirmedAt: Date | null;
  readonly assignedAt: Date | null;
  readonly pickedUpAt: Date | null;
  readonly inTransitAt: Date | null;
  readonly outForDeliveryAt: Date | null;
  readonly deliveredAt: Date | null;
  readonly deliveryFailedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly returnedAt: Date | null;
}

const instantArb = fc
  .integer({ min: -40 * DAY_MS, max: 10 * DAY_MS })
  .map((offset) => new Date(RECEIVED.getTime() + offset));

const lifecycleArb: fc.Arbitrary<LifecycleSample> = fc.record({
  createdAt: fc.option(instantArb, { nil: null }),
  confirmedAt: fc.option(instantArb, { nil: null }),
  assignedAt: fc.option(instantArb, { nil: null }),
  pickedUpAt: fc.option(instantArb, { nil: null }),
  inTransitAt: fc.option(instantArb, { nil: null }),
  outForDeliveryAt: fc.option(instantArb, { nil: null }),
  deliveredAt: fc.option(instantArb, { nil: null }),
  deliveryFailedAt: fc.option(instantArb, { nil: null }),
  cancelledAt: fc.option(instantArb, { nil: null }),
  returnedAt: fc.option(instantArb, { nil: null }),
});

/** An interval generator that always stays inside the accepted bounds. */
const intervalArb = fc
  .tuple(
    fc.integer({ min: -35 * DAY_MS, max: -1 * DAY_MS }),
    fc.integer({ min: 1, max: 30 * DAY_MS }),
  )
  .map(([fromOffset, span]) => {
    const from = new Date(RECEIVED.getTime() + fromOffset);
    const to = new Date(from.getTime() + span);
    return { from: from.toISOString(), to: to.toISOString() };
  });

/** Reference count: rows whose mapped timestamp lies inside `[from, to)`. */
function referenceCount(
  rows: readonly LifecycleSample[],
  status: AnalyticsStatus,
  from: Date,
  to: Date,
): number {
  const field = STATUS_TIMESTAMP_FIELD[status] as keyof LifecycleSample;
  return rows.filter((row) => {
    const value = row[field];
    return (
      value instanceof Date && value.getTime() >= from.getTime() && value.getTime() < to.getTime()
    );
  }).length;
}

function serviceWith(rows: readonly LifecycleSample[], extra: Record<string, unknown> = {}) {
  const prisma = {
    shipment: { findMany: jest.fn().mockResolvedValue(rows) },
    customer: { count: jest.fn().mockResolvedValue(0) },
    courier: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    assignment: { findMany: jest.fn().mockResolvedValue([]) },
    deliveryEvent: { findMany: jest.fn().mockResolvedValue([]) },
    ...extra,
  };
  return {
    service: new AnalyticsService(clock, prisma as unknown as PrismaService),
    prisma,
  };
}

describe('Feature: orbit-backend, Property 28: Analytics equals the reference interval model', () => {
  it('matches a reference half-open interval count for every status', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(lifecycleArb, { minLength: 0, maxLength: 25 }),
        intervalArb,
        async (rows, interval) => {
          const { service } = serviceWith(rows);
          const view = await service.overview(interval);
          const from = new Date(interval.from);
          const to = new Date(interval.to);

          for (const status of ALL_STATUSES) {
            const field = BUCKET_FIELD_FOR_STATUS[status] as keyof typeof view;
            expect(view[field]).toBe(referenceCount(rows, status, from, to));
          }
          expect(view.totalShipments).toBe(referenceCount(rows, 'CREATED', from, to));
          // Outcome mirrors agree with their status counts.
          expect(view.deliveredShipments).toBe(view.delivered);
          expect(view.deliveryFailedShipments).toBe(view.deliveryFailed);
          expect(view.cancelledShipments).toBe(view.cancelled);
          // Every value is a non-negative integer.
          for (const value of Object.values(view)) {
            expect(Number.isInteger(value)).toBe(true);
            expect(value as number).toBeGreaterThanOrEqual(0);
          }
        },
      ),
      { numRuns: 150 },
    );
  }, 90000);

  it('treats the interval boundaries as half-open in every run', async () => {
    await fc.assert(
      fc.asyncProperty(intervalArb, async (interval) => {
        const from = new Date(interval.from);
        const to = new Date(interval.to);
        const rows: LifecycleSample[] = [
          { ...emptyLifecycle(), createdAt: from },
          { ...emptyLifecycle(), createdAt: to },
          { ...emptyLifecycle(), createdAt: new Date(from.getTime() - 1) },
          { ...emptyLifecycle(), createdAt: new Date(to.getTime() - 1) },
        ];
        const { service } = serviceWith(rows);
        const view = await service.overview(interval);
        // The lower bound is included and the upper bound excluded.
        expect(view.created).toBe(2);
        expect(withinInterval(from, from, to)).toBe(true);
        expect(withinInterval(to, from, to)).toBe(false);
      }),
      { numRuns: 150 },
    );
  }, 60000);

  it('partitions the interval across buckets without gaps or overlaps', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(lifecycleArb, { minLength: 0, maxLength: 20 }),
        intervalArb,
        fc.constantFrom(...TIMEZONES),
        fc.constantFrom(...BUCKETS),
        async (rows, interval, timezone, bucket) => {
          const { service } = serviceWith(rows);
          const query = { ...interval, timezone, bucket };
          const buckets = await service.shipments(query);
          const resolved = resolveAnalyticsQuery(query, RECEIVED);

          // Buckets are ascending and each starts at a local bucket boundary.
          const starts = buckets.map((row) => new Date(row.bucketStart).getTime());
          expect([...starts].sort((a, b) => a - b)).toEqual(starts);
          for (const row of buckets) {
            const parts = localParts(new Date(row.bucketStart), timezone);
            expect(parts.hour).toBe(0);
            expect(parts.minute).toBe(0);
            if (bucket === 'month') {
              expect(parts.day).toBe(1);
            }
          }

          // Summing each bucket reproduces the interval total for every status.
          for (const status of ALL_STATUSES) {
            const field = BUCKET_FIELD_FOR_STATUS[status];
            const summed = buckets.reduce(
              (total, row) => total + ((row as unknown as Record<string, number>)[field] ?? 0),
              0,
            );
            expect(summed).toBe(referenceCount(rows, status, resolved.from, resolved.to));
          }

          // The generated bucket starts match the pure generator exactly.
          const expectedStarts = generateBuckets(resolved.from, resolved.to, timezone, bucket).map(
            (date) => date.toISOString(),
          );
          expect(buckets.map((row) => row.bucketStart)).toEqual(expectedStarts);

          // Consecutive buckets are adjacent: each ends where the next begins.
          for (let index = 0; index + 1 < buckets.length; index += 1) {
            const current = new Date(buckets[index]?.bucketStart ?? 0);
            const next = new Date(buckets[index + 1]?.bucketStart ?? 0);
            expect(nextBucketStart(current, timezone, bucket).toISOString()).toBe(
              next.toISOString(),
            );
          }
        },
      ),
      { numRuns: 150 },
    );
  }, 120000);

  it('computes courier averages with exact half-up rounding', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 1, max: 100_000 }), { minLength: 0, maxLength: 12 }),
        intervalArb,
        async (durationsSeconds, interval) => {
          const from = new Date(interval.from);
          const to = new Date(interval.to);
          const midpoint = new Date(Math.floor((from.getTime() + to.getTime()) / 2));

          const assignments = durationsSeconds.map((_seconds, index) => ({
            courierId: 'courier-1',
            shipmentId: `ship-${index}`,
            assignedAt: from,
            endedAt: midpoint,
            endReason: 'DELIVERED' as const,
          }));
          const shipments = durationsSeconds.map((seconds, index) => ({
            id: `ship-${index}`,
            pickedUpAt: new Date(midpoint.getTime() - seconds * 1000),
            deliveredAt: midpoint,
          }));

          const { service } = serviceWith([], {
            shipment: { findMany: jest.fn().mockResolvedValue(shipments) },
            courier: {
              count: jest.fn().mockResolvedValue(1),
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'courier-1',
                  employeeCode: 'ORB-C-AAA111',
                  user: { firstName: 'A', lastName: 'B' },
                },
              ]),
            },
            assignment: { findMany: jest.fn().mockResolvedValue(assignments) },
          });

          const rows = await service.couriers(interval);
          const row = rows[0];
          expect(row).toBeDefined();

          // Reference arithmetic: mean of minute durations, rounded half up.
          const samples = durationsSeconds.map((seconds) => seconds / 60);
          const expected =
            samples.length === 0
              ? null
              : roundHalfUpHundredth(
                  samples.reduce((sum, value) => sum + value, 0) / samples.length,
                );
          expect(row?.averageDeliveryMinutes).toBe(expected);
          expect(row?.deliveredCount).toBe(durationsSeconds.length);
          expect(row?.assignedCount).toBe(durationsSeconds.length);
          // Exactly the declared key set, and no identity or contact value.
          expect(Object.keys(row ?? {}).sort()).toEqual([
            'activeCount',
            'assignedCount',
            'averageDeliveryMinutes',
            'deliveredCount',
            'deliveryFailedCount',
            'employeeCode',
            'firstName',
            'id',
            'lastName',
          ]);
        },
      ),
      { numRuns: 150 },
    );
  }, 90000);

  it('rejects every interval outside the accepted bounds', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          // Reversed or empty interval.
          fc.integer({ min: 0, max: 10 * DAY_MS }).map((span) => ({
            from: new Date(RECEIVED.getTime()).toISOString(),
            to: new Date(RECEIVED.getTime() - span).toISOString(),
          })),
          // Longer than the maximum span.
          fc.integer({ min: 1, max: 400 * DAY_MS }).map((extra) => ({
            from: new Date(RECEIVED.getTime() - MAX_INTERVAL_DAYS * DAY_MS - extra).toISOString(),
            to: RECEIVED.toISOString(),
          })),
        ),
        (interval) => {
          expect(() => resolveAnalyticsQuery(interval, RECEIVED)).toThrow();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('rejects every unrecognized timezone and accepts every supported one', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TIMEZONES),
        fc.constantFrom('Mars/Olympus', 'Nowhere', 'UTC+7', ''),
        (good, bad) => {
          expect(() => resolveAnalyticsQuery({ timezone: good }, RECEIVED)).not.toThrow();
          expect(() => resolveAnalyticsQuery({ timezone: bad }, RECEIVED)).toThrow();
        },
      ),
      { numRuns: 150 },
    );
  });
});

function emptyLifecycle(): LifecycleSample {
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
  };
}

// Keep the Prisma import meaningful for decimal-typed projections elsewhere.
void Prisma;
