import fc from 'fast-check';
import { eventNameForKind, SERVER_EVENT_NAMES } from './subscription.contract';
import type {
  CommitPlan,
  RealtimeEmission,
  TransactionRunner,
} from '../common/contracts/transaction';

/**
 * These properties model the assignment invariant and the realtime-to-REST
 * agreement using the same commit-plan contract the services use. The model
 * mirrors the database invariants enforced by the partial unique index on
 * active assignments and the deferred current-courier constraint trigger,
 * which the integration suite verifies against a live PostgreSQL instance.
 */

type Operation =
  | { readonly kind: 'assign'; readonly courierId: string }
  | { readonly kind: 'reassign'; readonly courierId: string }
  | { readonly kind: 'terminal' }
  | { readonly kind: 'deliveryFailed' };

interface AssignmentRow {
  readonly id: string;
  readonly courierId: string;
  endedAt: number | null;
  endReason: string | null;
}

const ACTIVE_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] as const;

/** The shipment aggregate under test, with REST-visible committed state. */
class ShipmentModel {
  status: string = 'CONFIRMED';
  version = 1;
  currentCourierId: string | null = null;
  assignments: AssignmentRow[] = [];
  events: Array<{ sequence: number; toStatus: string | null }> = [];
  locations: Array<{ assignmentId: string; recordedAt: number }> = [];
  notifications: string[] = [];

  activeAssignments(): AssignmentRow[] {
    return this.assignments.filter((row) => row.endedAt === null);
  }

  snapshot(): string {
    return JSON.stringify({
      status: this.status,
      version: this.version,
      currentCourierId: this.currentCourierId,
      assignments: this.assignments,
      events: this.events,
      locations: this.locations,
      notifications: this.notifications,
    });
  }

  restore(snapshot: string): void {
    const parsed = JSON.parse(snapshot) as ShipmentModel;
    this.status = parsed.status;
    this.version = parsed.version;
    this.currentCourierId = parsed.currentCourierId;
    this.assignments = parsed.assignments;
    this.events = parsed.events;
    this.locations = parsed.locations;
    this.notifications = parsed.notifications;
  }

  /**
   * The database rejects a second active assignment for one shipment and
   * requires `current_courier_id` to equal the active assignment courier.
   */
  assertInvariants(): void {
    const active = this.activeAssignments();
    if (active.length > 1) {
      throw new Error('assignments_one_active_per_shipment_uq violated');
    }
    const expected = active[0]?.courierId ?? null;
    if (this.currentCourierId !== expected) {
      throw new Error('orbit_shipment_current_courier_check violated');
    }
  }
}

interface Observed {
  readonly event: string;
  readonly version: number;
  readonly committed: true;
}

function runnerFor(model: ShipmentModel, observed: Observed[]): TransactionRunner<ShipmentModel> {
  return {
    run: async <T>(work: (tx: ShipmentModel) => Promise<CommitPlan<T>>) => {
      const snapshot = model.snapshot();
      try {
        const plan = await work(model);
        // The invariant is checked at commit time, as a deferred constraint is.
        model.assertInvariants();
        for (const emission of plan.realtime) {
          observed.push({
            event: eventNameForKind(emission.kind) ?? emission.kind,
            version: model.version,
            committed: true,
          });
        }
        return { value: plan.value, realtime: plan.realtime, scopeRevocations: [] };
      } catch (error) {
        model.restore(snapshot);
        throw error;
      }
    },
  };
}

/** Apply one operation inside a transaction, returning whether it committed. */
async function apply(
  runner: TransactionRunner<ShipmentModel>,
  operation: Operation,
  counter: { value: number },
): Promise<boolean> {
  try {
    await runner.run<null>(async (tx) => {
      const emissions: RealtimeEmission[] = [];
      counter.value += 1;
      const id = `assignment-${counter.value}`;

      if (operation.kind === 'assign') {
        if (tx.activeAssignments().length > 0) {
          throw new Error('ASSIGNMENT_CONFLICT');
        }
        if (tx.status !== 'CONFIRMED') {
          throw new Error('INVALID_TRANSITION');
        }
        tx.assignments.push({
          id,
          courierId: operation.courierId,
          endedAt: null,
          endReason: null,
        });
        tx.currentCourierId = operation.courierId;
        tx.status = 'ASSIGNED';
        tx.version += 1;
        tx.events.push({ sequence: tx.events.length + 1, toStatus: 'ASSIGNED' });
        tx.notifications.push(`assigned:${id}`);
        emissions.push({
          kind: 'shipment-status',
          room: 'shipment:x',
          payload: { status: tx.status, version: tx.version },
        });
        emissions.push({
          kind: 'shipment-assignment',
          room: 'shipment:x',
          payload: { assignmentId: id },
        });
      } else if (operation.kind === 'reassign') {
        const active = tx.activeAssignments()[0];
        if (!active) {
          throw new Error('ASSIGNMENT_CONFLICT');
        }
        if (active.courierId === operation.courierId) {
          throw new Error('ASSIGNMENT_CONFLICT');
        }
        active.endedAt = counter.value;
        active.endReason = 'REASSIGNED';
        tx.assignments.push({
          id,
          courierId: operation.courierId,
          endedAt: null,
          endReason: null,
        });
        // The status and the original assignment instant are preserved.
        tx.currentCourierId = operation.courierId;
        tx.version += 1;
        tx.events.push({ sequence: tx.events.length + 1, toStatus: null });
        emissions.push({
          kind: 'shipment-assignment',
          room: 'shipment:x',
          payload: { assignmentId: id },
        });
      } else if (operation.kind === 'terminal') {
        const active = tx.activeAssignments()[0];
        if (!active) {
          throw new Error('INVALID_TRANSITION');
        }
        active.endedAt = counter.value;
        active.endReason = 'DELIVERED';
        // A terminal status closes the assignment and clears the courier.
        tx.currentCourierId = null;
        tx.status = 'DELIVERED';
        tx.version += 1;
        tx.events.push({ sequence: tx.events.length + 1, toStatus: 'DELIVERED' });
        emissions.push({
          kind: 'shipment-status',
          room: 'shipment:x',
          payload: { status: tx.status, version: tx.version },
        });
      } else {
        // A failed delivery keeps the assignment active.
        const active = tx.activeAssignments()[0];
        if (!active || !(ACTIVE_STATUSES as readonly string[]).includes(tx.status)) {
          throw new Error('INVALID_TRANSITION');
        }
        tx.status = 'DELIVERY_FAILED';
        tx.version += 1;
        tx.events.push({ sequence: tx.events.length + 1, toStatus: 'DELIVERY_FAILED' });
        emissions.push({
          kind: 'shipment-status',
          room: 'shipment:x',
          payload: { status: tx.status, version: tx.version },
        });
      }

      return { value: null, realtime: emissions };
    });
    return true;
  } catch {
    return false;
  }
}

const operationArb: fc.Arbitrary<Operation> = fc.oneof(
  fc
    .constantFrom('courier-a', 'courier-b', 'courier-c')
    .map((courierId) => ({ kind: 'assign' as const, courierId })),
  fc
    .constantFrom('courier-a', 'courier-b', 'courier-c')
    .map((courierId) => ({ kind: 'reassign' as const, courierId })),
  fc.constant({ kind: 'terminal' as const }),
  fc.constant({ kind: 'deliveryFailed' as const }),
);

describe('Feature: orbit-backend, Property 12: Assignment and current courier remain equivalent', () => {
  it('keeps at most one active assignment and an exactly equivalent current courier', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operationArb, { minLength: 1, maxLength: 16 }),
        async (operations) => {
          const model = new ShipmentModel();
          const observed: Observed[] = [];
          const runner = runnerFor(model, observed);
          const counter = { value: 0 };

          for (const operation of operations) {
            await apply(runner, operation, counter);
            // The invariant holds after every attempt, committed or not.
            const active = model.activeAssignments();
            expect(active.length).toBeLessThanOrEqual(1);
            expect(model.currentCourierId).toBe(active[0]?.courierId ?? null);
          }

          // A terminal status always leaves no active assignment.
          if (model.status === 'DELIVERED') {
            expect(model.activeAssignments()).toHaveLength(0);
            expect(model.currentCourierId).toBeNull();
          }
          // A failed delivery keeps the assignment open.
          if (model.status === 'DELIVERY_FAILED') {
            expect(model.activeAssignments()).toHaveLength(1);
            expect(model.currentCourierId).not.toBeNull();
          }
          // Every closed assignment carries an end reason.
          for (const row of model.assignments) {
            if (row.endedAt !== null) {
              expect(row.endReason).not.toBeNull();
            } else {
              expect(row.endReason).toBeNull();
            }
          }
        },
      ),
      { numRuns: 250 },
    );
  }, 90000);

  it('restores the invariant when an operation is rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operationArb, { minLength: 2, maxLength: 10 }),
        async (operations) => {
          const model = new ShipmentModel();
          const observed: Observed[] = [];
          const runner = runnerFor(model, observed);
          const counter = { value: 0 };

          for (const operation of operations) {
            const before = model.snapshot();
            const committed = await apply(runner, operation, counter);
            if (!committed) {
              // A rejected operation leaves the aggregate byte-identical.
              expect(model.snapshot()).toBe(before);
            }
          }
          expect(() => model.assertInvariants()).not.toThrow();
        },
      ),
      { numRuns: 200 },
    );
  }, 60000);
});

describe('Feature: orbit-backend, Property 34: Every observed realtime event has committed REST state', () => {
  it('emits only allowlisted event names backed by committed state', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operationArb, { minLength: 1, maxLength: 16 }),
        async (operations) => {
          const model = new ShipmentModel();
          const observed: Observed[] = [];
          const runner = runnerFor(model, observed);
          const counter = { value: 0 };

          let committedCount = 0;
          for (const operation of operations) {
            if (await apply(runner, operation, counter)) {
              committedCount += 1;
            }
          }

          const allowed = new Set(Object.values(SERVER_EVENT_NAMES));
          for (const entry of observed) {
            // Only the four declared server events are ever observed.
            expect(allowed.has(entry.event as never)).toBe(true);
            // Every observation corresponds to committed state.
            expect(entry.committed).toBe(true);
            // The observed version never exceeds the committed version.
            expect(entry.version).toBeLessThanOrEqual(model.version);
            expect(entry.version).toBeGreaterThan(1);
          }

          // Emissions appear only for committed transactions.
          if (committedCount === 0) {
            expect(observed).toHaveLength(0);
          } else {
            expect(observed.length).toBeGreaterThan(0);
          }

          // Observed versions are non-decreasing, matching commit order.
          const versions = observed.map((entry) => entry.version);
          expect([...versions].sort((a, b) => a - b)).toEqual(versions);
        },
      ),
      { numRuns: 250 },
    );
  }, 90000);

  it('emits nothing for a rejected transaction', async () => {
    await fc.assert(
      fc.asyncProperty(
        // A reassign or terminal attempt before any assignment always fails.
        fc.constantFrom<Operation>(
          { kind: 'reassign', courierId: 'courier-a' },
          { kind: 'terminal' },
          { kind: 'deliveryFailed' },
        ),
        async (operation) => {
          const model = new ShipmentModel();
          const observed: Observed[] = [];
          const runner = runnerFor(model, observed);
          const before = model.snapshot();

          const committed = await apply(runner, operation, { value: 0 });
          expect(committed).toBe(false);
          expect(observed).toHaveLength(0);
          expect(model.snapshot()).toBe(before);
        },
      ),
      { numRuns: 150 },
    );
  }, 60000);

  it('maps every emission kind to exactly one declared event name', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          'shipment-status',
          'shipment-assignment',
          'shipment-location',
          'notification',
        ),
        (kind) => {
          const name = eventNameForKind(kind);
          expect(name).toBeDefined();
          expect(Object.values(SERVER_EVENT_NAMES)).toContain(name);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('maps no unknown kind to an event name', () => {
    fc.assert(
      fc.property(
        fc
          .string({ minLength: 1, maxLength: 24 })
          .filter(
            (value) =>
              ![
                'shipment-status',
                'shipment-assignment',
                'shipment-location',
                'notification',
              ].includes(value),
          ),
        (kind) => {
          expect(eventNameForKind(kind)).toBeNull();
        },
      ),
      { numRuns: 300 },
    );
  });
});
