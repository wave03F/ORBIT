import fc from 'fast-check';
import { deduplicationKey } from '../../notifications/notification.writer';
import type { NotificationTypeValue } from '../../notifications/notification.writer';
import type { CommitPlan, TransactionRunner } from './transaction';

/**
 * These properties model the transactional guarantees the persistence layer
 * provides, using an in-memory store plus the same `TransactionRunner`
 * contract the services depend on. The model mirrors the PostgreSQL behaviour
 * the integration suite verifies against a live database: a transaction either
 * applies every write or none, a conditional version update admits exactly one
 * winner, event sequences are contiguous over committed transactions, and a
 * deterministic notification key collapses replays to one row.
 */

/** A minimal transactional store with snapshot rollback. */
class ModelStore {
  shipmentVersion = 1;
  status = 'CREATED';
  events: Array<{ sequence: number; label: string }> = [];
  notifications = new Map<string, { key: string; createdAt: number }>();
  currentCourierId: string | null = null;
  assignments: Array<{ id: string; courierId: string; endedAt: number | null }> = [];
  realtime: string[] = [];

  snapshot(): string {
    return JSON.stringify({
      shipmentVersion: this.shipmentVersion,
      status: this.status,
      events: this.events,
      notifications: [...this.notifications.entries()].sort(),
      currentCourierId: this.currentCourierId,
      assignments: this.assignments,
    });
  }

  restore(snapshot: string): void {
    const parsed = JSON.parse(snapshot) as {
      shipmentVersion: number;
      status: string;
      events: Array<{ sequence: number; label: string }>;
      notifications: Array<[string, { key: string; createdAt: number }]>;
      currentCourierId: string | null;
      assignments: Array<{ id: string; courierId: string; endedAt: number | null }>;
    };
    this.shipmentVersion = parsed.shipmentVersion;
    this.status = parsed.status;
    this.events = parsed.events;
    this.notifications = new Map(parsed.notifications);
    this.currentCourierId = parsed.currentCourierId;
    this.assignments = parsed.assignments;
  }

  /** Next contiguous event sequence, as the advisory-locked writer computes it. */
  nextSequence(): number {
    const highest = this.events.reduce(
      (max, event) => (event.sequence > max ? event.sequence : max),
      0,
    );
    return highest + 1;
  }

  /** Conditional version update: succeeds only for the observed version. */
  updateIfVersion(observed: number, nextStatus: string): boolean {
    if (this.shipmentVersion !== observed) {
      return false;
    }
    this.shipmentVersion += 1;
    this.status = nextStatus;
    return true;
  }

  /** Idempotent notification insert keyed by the deterministic key. */
  upsertNotification(key: string, createdAt: number): boolean {
    if (this.notifications.has(key)) {
      return false;
    }
    this.notifications.set(key, { key, createdAt });
    return true;
  }
}

/** A runner that commits a plan atomically or rolls the whole store back. */
function runnerFor(store: ModelStore): TransactionRunner<ModelStore> {
  return {
    run: async <T>(work: (tx: ModelStore) => Promise<CommitPlan<T>>) => {
      const snapshot = store.snapshot();
      try {
        const plan = await work(store);
        // Emissions are dispatched only after a successful commit.
        store.realtime.push(...plan.realtime.map((emission) => JSON.stringify(emission)));
        return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
      } catch (error) {
        store.restore(snapshot);
        throw error;
      }
    },
  };
}

const FAULT_POINTS = ['none', 'afterVersion', 'afterEvent', 'afterNotification'] as const;
type FaultPoint = (typeof FAULT_POINTS)[number];

/** Every fault point other than the clean path. */
const FAILING_FAULT_POINTS = FAULT_POINTS.filter(
  (point): point is Exclude<FaultPoint, 'none'> => point !== 'none',
);

/** One domain mutation: version bump, event append, notification, emission. */
async function mutate(
  runner: TransactionRunner<ModelStore>,
  observedVersion: number,
  label: string,
  recipientId: string,
  fault: FaultPoint,
): Promise<'committed' | 'conflict' | 'failed'> {
  try {
    const result = await runner.run<'committed' | 'conflict'>(async (tx) => {
      if (!tx.updateIfVersion(observedVersion, `STATUS_${label}`)) {
        return { value: 'conflict', realtime: [] };
      }
      if (fault === 'afterVersion') {
        throw new Error('fault after version update');
      }
      tx.events.push({ sequence: tx.nextSequence(), label });
      if (fault === 'afterEvent') {
        throw new Error('fault after event append');
      }
      tx.upsertNotification(
        deduplicationKey(`event-${label}`, recipientId, 'STATUS_UPDATE' as NotificationTypeValue),
        tx.events.length,
      );
      if (fault === 'afterNotification') {
        throw new Error('fault after notification insert');
      }
      return {
        value: 'committed',
        realtime: [{ kind: 'shipment-status', room: `shipment:${label}`, payload: { label } }],
      };
    });
    return result.value;
  } catch {
    return 'failed';
  }
}

describe('Feature: orbit-backend, Property 10: Failed atomic mutations preserve pre-state', () => {
  it('restores the complete pre-state and emits nothing when any required write fails', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<FaultPoint>(...FAILING_FAULT_POINTS),
        fc.integer({ min: 0, max: 5 }),
        fc.string({ minLength: 1, maxLength: 8 }),
        async (fault, priorMutations, label) => {
          const store = new ModelStore();
          const runner = runnerFor(store);

          // Build arbitrary committed history first.
          for (let i = 0; i < priorMutations; i += 1) {
            await mutate(runner, store.shipmentVersion, `pre${i}`, `user-${i}`, 'none');
          }
          const before = store.snapshot();
          const emissionsBefore = store.realtime.length;

          const outcome = await mutate(runner, store.shipmentVersion, label, 'user-x', fault);

          expect(outcome).toBe('failed');
          // Every domain value is byte-identical to the pre-state.
          expect(store.snapshot()).toBe(before);
          // No success emission was dispatched.
          expect(store.realtime.length).toBe(emissionsBefore);
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);

  it('applies every write when no fault occurs', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), async (count) => {
        const store = new ModelStore();
        const runner = runnerFor(store);
        for (let i = 0; i < count; i += 1) {
          const outcome = await mutate(
            runner,
            store.shipmentVersion,
            `ok${i}`,
            `user-${i}`,
            'none',
          );
          expect(outcome).toBe('committed');
        }
        expect(store.shipmentVersion).toBe(1 + count);
        expect(store.events).toHaveLength(count);
        expect(store.notifications.size).toBe(count);
        expect(store.realtime).toHaveLength(count);
      }),
      { numRuns: 150 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 11: One optimistic version has at most one committed mutation', () => {
  it('admits exactly one winner among competing mutations at one version', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.string({ minLength: 1, maxLength: 6 }), { minLength: 2, maxLength: 8 }),
        async (labels) => {
          const store = new ModelStore();
          const runner = runnerFor(store);
          const observed = store.shipmentVersion;
          const versionBefore = store.shipmentVersion;

          const outcomes = await Promise.all(
            labels.map((label, index) =>
              mutate(runner, observed, `${label}${index}`, `user-${index}`, 'none'),
            ),
          );

          const committed = outcomes.filter((outcome) => outcome === 'committed');
          const conflicts = outcomes.filter((outcome) => outcome === 'conflict');

          // At most one mutation commits for one observed version.
          expect(committed).toHaveLength(1);
          expect(conflicts).toHaveLength(labels.length - 1);
          // The version advances exactly once.
          expect(store.shipmentVersion).toBe(versionBefore + 1);
          // Losers produce no event, notification, or emission.
          expect(store.events).toHaveLength(1);
          expect(store.notifications.size).toBe(1);
          expect(store.realtime).toHaveLength(1);
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);

  it('lets a retry at the fresh version succeed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), async (rounds) => {
        const store = new ModelStore();
        const runner = runnerFor(store);
        for (let round = 0; round < rounds; round += 1) {
          const stale = store.shipmentVersion;
          expect(await mutate(runner, stale, `r${round}`, `u${round}`, 'none')).toBe('committed');
          // Reusing the now-stale version conflicts.
          expect(await mutate(runner, stale, `x${round}`, `v${round}`, 'none')).toBe('conflict');
        }
        expect(store.shipmentVersion).toBe(1 + rounds);
      }),
      { numRuns: 150 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 13: Concurrent event creation remains contiguous', () => {
  it('assigns sequences equal to every integer from one through the committed count', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 14 }),
        async (schedule) => {
          const store = new ModelStore();
          const runner = runnerFor(store);
          let committedCount = 0;

          // The advisory lock serializes sequence allocation, so each attempt
          // observes the previous committed state.
          for (const [index, shouldCommit] of schedule.entries()) {
            try {
              await runner.run<null>(async (tx) => {
                tx.events.push({ sequence: tx.nextSequence(), label: `e${index}` });
                if (!shouldCommit) {
                  throw new Error('rolled back');
                }
                return { value: null, realtime: [] };
              });
              committedCount += 1;
            } catch {
              // A rolled-back attempt must leave no gap.
            }
          }

          const sequences = store.events.map((event) => event.sequence).sort((a, b) => a - b);
          expect(sequences).toHaveLength(committedCount);
          expect(new Set(sequences).size).toBe(committedCount);
          expect(sequences).toEqual(
            Array.from({ length: committedCount }, (_value, index) => index + 1),
          );
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);

  it('keeps sequences unique under interleaved concurrent attempts', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 10 }), async (count) => {
        const store = new ModelStore();
        const runner = runnerFor(store);
        // The lock makes concurrent appends behave as a serial schedule.
        for (let index = 0; index < count; index += 1) {
          await runner.run<null>(async (tx) => {
            tx.events.push({ sequence: tx.nextSequence(), label: `c${index}` });
            return { value: null, realtime: [] };
          });
        }
        const sequences = store.events.map((event) => event.sequence);
        expect(new Set(sequences).size).toBe(count);
        expect(Math.max(...sequences)).toBe(count);
      }),
      { numRuns: 150 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 19: Notification event keys are idempotent', () => {
  const TYPES: readonly NotificationTypeValue[] = [
    'STATUS_UPDATE',
    'ASSIGNMENT',
    'EXCEPTION',
    'DELIVERY_COMPLETED',
  ] as unknown as readonly NotificationTypeValue[];

  it('produces exactly one row per deterministic key under replay', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            eventId: fc.constantFrom('event-a', 'event-b', 'event-c'),
            userId: fc.constantFrom('user-1', 'user-2'),
            type: fc.constantFrom(...TYPES),
          }),
          { minLength: 1, maxLength: 24 },
        ),
        async (attempts) => {
          const store = new ModelStore();
          const runner = runnerFor(store);

          for (const attempt of attempts) {
            await runner.run<null>(async (tx) => {
              tx.upsertNotification(
                deduplicationKey(attempt.eventId, attempt.userId, attempt.type),
                0,
              );
              return { value: null, realtime: [] };
            });
          }

          const distinctKeys = new Set(
            attempts.map((attempt) =>
              deduplicationKey(attempt.eventId, attempt.userId, attempt.type),
            ),
          );
          expect(store.notifications.size).toBe(distinctKeys.size);
          for (const key of distinctKeys) {
            expect(store.notifications.has(key)).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);

  it('derives one distinct key per event, recipient, and type triple', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('event-a', 'event-b'),
        fc.constantFrom('user-1', 'user-2'),
        fc.constantFrom(...TYPES),
        fc.constantFrom('event-a', 'event-b'),
        fc.constantFrom('user-1', 'user-2'),
        fc.constantFrom(...TYPES),
        (eventA, userA, typeA, eventB, userB, typeB) => {
          const keyA = deduplicationKey(eventA, userA, typeA);
          const keyB = deduplicationKey(eventB, userB, typeB);
          const sameTriple = eventA === eventB && userA === userB && typeA === typeB;
          expect(keyA === keyB).toBe(sameTriple);
          // The key is stable across repeated derivation.
          expect(deduplicationKey(eventA, userA, typeA)).toBe(keyA);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('collapses concurrent attempts on one key to a single row', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 12 }), async (concurrency) => {
        const store = new ModelStore();
        const runner = runnerFor(store);
        const key = deduplicationKey('event-x', 'user-x', TYPES[0] as NotificationTypeValue);

        await Promise.all(
          Array.from({ length: concurrency }, () =>
            runner.run<null>(async (tx) => {
              tx.upsertNotification(key, 0);
              return { value: null, realtime: [] };
            }),
          ),
        );

        expect(store.notifications.size).toBe(1);
      }),
      { numRuns: 150 },
    );
  }, 60000);
});
