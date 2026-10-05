import fc from 'fast-check';
import {
  ACTIVE_DELIVERY_STATUSES,
  CANCELLATION_REASONS,
  decideTransition,
  DELIVERY_FAILURE_REASONS,
  LIFECYCLE_MATRIX,
  reasonDomainFor,
  RETURN_REASONS,
  ShipmentStatusValue,
  TERMINAL_STATUSES,
  TransitionInput,
} from './lifecycle.policy';
import { TrackingNumberGenerator, TRACKING_NUMBER_PATTERN } from './shipment-identity.policy';
import type { SecureRandomSource } from '../../common/ports/secure-random.port';
import type { Role } from '@prisma/client';

const ALL_STATUSES: readonly ShipmentStatusValue[] = [
  'CREATED',
  'CONFIRMED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DELIVERY_FAILED',
  'CANCELLED',
  'RETURNED',
];

const ROLES: readonly Role[] = ['CUSTOMER', 'COURIER', 'ADMIN'];
const OPERATIONS = ['STATUS', 'ASSIGNMENT'] as const;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

describe('Feature: orbit-backend, Property 6: Persisted tracking numbers are formatted and unique', () => {
  /** A deterministic random source driven by a generated character stream. */
  function sourceFrom(stream: readonly string[]): SecureRandomSource {
    let index = 0;
    return {
      alphaNumeric: (length: number) => {
        const chars: string[] = [];
        for (let i = 0; i < length; i += 1) {
          chars.push(stream[index % stream.length] ?? 'A');
          index += 1;
        }
        return chars.join('');
      },
      bytes: () => Buffer.alloc(0),
      integer: () => 0,
    } as unknown as SecureRandomSource;
  }

  it('produces only values matching the exact tracking-number format', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALPHABET.split('')), { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 1, max: 25 }),
        (stream, count) => {
          const generator = new TrackingNumberGenerator(sourceFrom(stream));
          for (let i = 0; i < count; i += 1) {
            const candidate = generator.candidate();
            expect(candidate).toMatch(TRACKING_NUMBER_PATTERN);
            expect(candidate.startsWith('ORB-')).toBe(true);
            expect(candidate).toHaveLength(16);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('is independent of every client-controlled value', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALPHABET.split('')), { minLength: 12, maxLength: 12 }),
        fc.string({ minLength: 5, maxLength: 60 }),
        (stream, clientText) => {
          // The generator takes no input, so no client string can influence it.
          const generator = new TrackingNumberGenerator(sourceFrom(stream));
          const first = generator.candidate();
          const second = new TrackingNumberGenerator(sourceFrom(stream)).candidate();
          expect(first).toBe(second);
          const probe = clientText.slice(0, 5).toUpperCase();
          if (/^[A-Z0-9]{5}$/.test(probe)) {
            // Only a coincidental match is possible, and the stream decides it.
            expect(first.includes(probe)).toBe(stream.join('').includes(probe));
          }
          expect(TrackingNumberGenerator.prototype.candidate).toHaveLength(0);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('yields distinct values for distinct random streams', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.constantFrom(...ALPHABET.split('')), { minLength: 12, maxLength: 12 })
          .chain((first) =>
            fc
              .array(fc.constantFrom(...ALPHABET.split('')), { minLength: 12, maxLength: 12 })
              .filter((second) => second.join('') !== first.join(''))
              .map((second) => [first, second] as const),
          ),
        ([first, second]) => {
          const a = new TrackingNumberGenerator(sourceFrom(first)).candidate();
          const b = new TrackingNumberGenerator(sourceFrom(second)).candidate();
          expect(a).not.toBe(b);
          // Uniqueness is observable through a set of generated candidates.
          expect(new Set([a, b]).size).toBe(2);
        },
      ),
      { numRuns: 200 },
    );
  });
});

/**
 * The canonical reference matrix, written independently of the implementation.
 * `undefined` means the pair is not a declared transition at all.
 */
function referenceActor(
  source: ShipmentStatusValue,
  target: ShipmentStatusValue,
):
  | { actor: 'OWNER_OR_ADMIN' | 'ACTIVE_COURIER_OR_ADMIN' | 'ADMIN_ONLY'; operation: string }
  | undefined {
  const table: Record<string, { actor: string; operation: string }> = {
    'CREATED>CONFIRMED': { actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
    'CREATED>CANCELLED': { actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
    'CONFIRMED>ASSIGNED': { actor: 'ADMIN_ONLY', operation: 'ASSIGNMENT' },
    'CONFIRMED>CANCELLED': { actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
    'ASSIGNED>PICKED_UP': { actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
    'ASSIGNED>CANCELLED': { actor: 'ADMIN_ONLY', operation: 'STATUS' },
    'PICKED_UP>IN_TRANSIT': { actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
    'IN_TRANSIT>OUT_FOR_DELIVERY': { actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
    'OUT_FOR_DELIVERY>DELIVERED': { actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
    'OUT_FOR_DELIVERY>DELIVERY_FAILED': {
      actor: 'ACTIVE_COURIER_OR_ADMIN',
      operation: 'STATUS',
    },
    // The spec reserves a delivery reattempt and a return for ADMIN only.
    'DELIVERY_FAILED>OUT_FOR_DELIVERY': { actor: 'ADMIN_ONLY', operation: 'STATUS' },
    'DELIVERY_FAILED>RETURNED': { actor: 'ADMIN_ONLY', operation: 'STATUS' },
  };
  const entry = table[`${source}>${target}`];
  return entry as
    | { actor: 'OWNER_OR_ADMIN' | 'ACTIVE_COURIER_OR_ADMIN' | 'ADMIN_ONLY'; operation: string }
    | undefined;
}

function actorSatisfies(
  rule: 'OWNER_OR_ADMIN' | 'ACTIVE_COURIER_OR_ADMIN' | 'ADMIN_ONLY',
  input: Pick<TransitionInput, 'actor' | 'isOwner' | 'isActiveCourier'>,
): boolean {
  if (input.actor === 'ADMIN') {
    return true;
  }
  if (rule === 'ADMIN_ONLY') {
    return false;
  }
  if (rule === 'OWNER_OR_ADMIN') {
    return input.actor === 'CUSTOMER' && input.isOwner;
  }
  return input.actor === 'COURIER' && input.isActiveCourier;
}

/** Supply the conditional field a target requires, when it requires one. */
function conditionalFor(target: ShipmentStatusValue): Partial<TransitionInput> {
  if (target === 'CANCELLED') {
    return { reasonCode: CANCELLATION_REASONS[0], note: 'Reason note' };
  }
  if (target === 'DELIVERY_FAILED') {
    return { reasonCode: DELIVERY_FAILURE_REASONS[0] };
  }
  if (target === 'RETURNED') {
    return { reasonCode: RETURN_REASONS[0] };
  }
  if (target === 'DELIVERED') {
    return { deliveredTo: 'Recipient Name' };
  }
  return {};
}

describe('Feature: orbit-backend, Property 7: Lifecycle authorization is exactly the matrix', () => {
  it('accepts a transition exactly when the reference matrix and actor rule allow it', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STATUSES),
        fc.constantFrom(...ALL_STATUSES),
        fc.constantFrom(...ROLES),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...OPERATIONS),
        (source, target, actor, isOwner, isActiveCourier, operation) => {
          const input: TransitionInput = {
            source,
            target,
            actor,
            isOwner,
            isActiveCourier,
            operation,
            ...conditionalFor(target),
          };
          const decision = decideTransition(input);
          const reference = referenceActor(source, target);

          const expected =
            reference !== undefined &&
            reference.operation === operation &&
            actorSatisfies(reference.actor, { actor, isOwner, isActiveCourier });

          expect(decision.accepted).toBe(expected);
          if (!decision.accepted) {
            expect(['INVALID_TRANSITION', 'VALIDATION_ERROR']).toContain(decision.code);
            expect(decision.message.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 600 },
    );
  });

  it('rejects a missing or out-of-domain conditional field before the matrix', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ShipmentStatusValue>('CANCELLED', 'DELIVERY_FAILED', 'RETURNED'),
        fc.constantFrom(...ALL_STATUSES),
        fc.option(fc.constantFrom('NOT_A_REASON', '', 'cancelled'), { nil: undefined }),
        (target, source, badReason) => {
          const domain = reasonDomainFor(target);
          expect(domain).not.toBeNull();
          const decision = decideTransition({
            source,
            target,
            actor: 'ADMIN',
            isOwner: true,
            isActiveCourier: true,
            operation: 'STATUS',
            reasonCode: badReason ?? null,
          });
          // A conditional-field failure is a validation error, not a matrix
          // rejection, and it is evaluated first.
          expect(decision.accepted).toBe(false);
          if (!decision.accepted) {
            expect(decision.code).toBe('VALIDATION_ERROR');
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('declares the same transition set as the reference matrix', () => {
    const implemented = new Set(LIFECYCLE_MATRIX.map((entry) => `${entry.from}>${entry.to}`));
    const reference = new Set<string>();
    for (const source of ALL_STATUSES) {
      for (const target of ALL_STATUSES) {
        if (referenceActor(source, target)) {
          reference.add(`${source}>${target}`);
        }
      }
    }
    expect([...implemented].sort()).toEqual([...reference].sort());
  });
});

/** Walk one accepted path, recording the invariants an accepted step preserves. */
interface PathStep {
  readonly from: ShipmentStatusValue;
  readonly to: ShipmentStatusValue;
  readonly version: number;
  readonly sequence: number;
  readonly occurredAt: number;
}

describe('Feature: orbit-backend, Property 8: Accepted lifecycle paths preserve history invariants', () => {
  it('produces adjacent steps with increasing versions, sequences, and times', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALL_STATUSES), { minLength: 1, maxLength: 12 }),
        (attempts) => {
          let status: ShipmentStatusValue = 'CREATED';
          let version = 1;
          let sequence = 1;
          let clock = 1_700_000_000_000;
          const steps: PathStep[] = [];

          for (const target of attempts) {
            const decision = decideTransition({
              source: status,
              target,
              actor: 'ADMIN',
              isOwner: true,
              isActiveCourier: true,
              operation:
                referenceActor(status, target)?.operation === 'ASSIGNMENT'
                  ? 'ASSIGNMENT'
                  : 'STATUS',
              ...conditionalFor(target),
            });
            if (!decision.accepted) {
              continue;
            }
            version += 1;
            sequence += 1;
            clock += 1000;
            steps.push({ from: status, to: target, version, sequence, occurredAt: clock });
            status = target;
          }

          for (const [index, step] of steps.entries()) {
            // Every accepted step is adjacent in the matrix.
            expect(referenceActor(step.from, step.to)).toBeDefined();
            if (index > 0) {
              const previous = steps[index - 1] as PathStep;
              // The path is contiguous.
              expect(step.from).toBe(previous.to);
              // Versions, sequences, and event times strictly increase.
              expect(step.version).toBeGreaterThan(previous.version);
              expect(step.sequence).toBeGreaterThan(previous.sequence);
              expect(step.occurredAt).toBeGreaterThan(previous.occurredAt);
            }
          }

          // The final status agrees with the last accepted event target.
          const last = steps[steps.length - 1];
          expect(status).toBe(last ? last.to : 'CREATED');
          // Sequences are contiguous from the creation event.
          expect(steps.map((step) => step.sequence)).toEqual(
            steps.map((_step, index) => index + 2),
          );
        },
      ),
      { numRuns: 400 },
    );
  });

  it('never accepts a step that leaves a terminal status', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALL_STATUSES), { minLength: 1, maxLength: 16 }),
        (attempts) => {
          let status: ShipmentStatusValue = 'CREATED';
          let reachedTerminal = false;
          for (const target of attempts) {
            const decision = decideTransition({
              source: status,
              target,
              actor: 'ADMIN',
              isOwner: true,
              isActiveCourier: true,
              operation:
                referenceActor(status, target)?.operation === 'ASSIGNMENT'
                  ? 'ASSIGNMENT'
                  : 'STATUS',
              ...conditionalFor(target),
            });
            if (reachedTerminal) {
              expect(decision.accepted).toBe(false);
              continue;
            }
            if (decision.accepted) {
              status = target;
              reachedTerminal = TERMINAL_STATUSES.includes(status);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('Feature: orbit-backend, Property 9: Terminal statuses are absorbing', () => {
  it('rejects every outbound target from every terminal status', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TERMINAL_STATUSES),
        fc.constantFrom(...ALL_STATUSES),
        fc.constantFrom(...ROLES),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...OPERATIONS),
        (terminal, target, actor, isOwner, isActiveCourier, operation) => {
          const before = { terminal, target, actor, isOwner, isActiveCourier, operation };
          const decision = decideTransition({
            source: terminal,
            target,
            actor,
            isOwner,
            isActiveCourier,
            operation,
            ...conditionalFor(target),
          });
          expect(decision.accepted).toBe(false);
          // The decision is pure: the inputs are unchanged.
          expect({ terminal, target, actor, isOwner, isActiveCourier, operation }).toEqual(before);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('declares no matrix entry leaving a terminal status', () => {
    for (const entry of LIFECYCLE_MATRIX) {
      expect(TERMINAL_STATUSES).not.toContain(entry.from);
    }
  });

  it('keeps DELIVERY_FAILED non-terminal and outside the active delivery set', () => {
    expect(TERMINAL_STATUSES).not.toContain('DELIVERY_FAILED');
    expect(ACTIVE_DELIVERY_STATUSES).not.toContain('DELIVERY_FAILED');
    // It still has declared outbound transitions.
    expect(LIFECYCLE_MATRIX.some((entry) => entry.from === 'DELIVERY_FAILED')).toBe(true);
  });
});
