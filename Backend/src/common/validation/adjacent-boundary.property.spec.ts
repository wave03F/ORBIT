import fc from 'fast-check';
import { isIntegerInRange, isStringLengthInRange } from './scalar-boundary';

/**
 * Feature: orbit-backend, Property 16: Adjacent out-of-bound values are rejected without mutation
 *
 * For any defined scalar boundary and any value immediately outside it,
 * validation rejects the value (HTTP 400 semantics) while in-range values and
 * exact boundary values are accepted. These pure checks mutate no state.
 */

describe('Feature: orbit-backend, Property 16: Adjacent out-of-bound values are rejected without mutation', () => {
  it('rejects integers immediately outside the inclusive range and accepts the boundaries', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: 0, max: 2000 }),
        (min, span) => {
          const max = min + span;
          // Exact boundaries are accepted.
          expect(isIntegerInRange(min, min, max)).toBe(true);
          expect(isIntegerInRange(max, min, max)).toBe(true);
          // Immediately-adjacent values are rejected.
          expect(isIntegerInRange(min - 1, min, max)).toBe(false);
          expect(isIntegerInRange(max + 1, min, max)).toBe(false);
          // A midpoint is accepted.
          const mid = Math.floor((min + max) / 2);
          expect(isIntegerInRange(mid, min, max)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('rejects string lengths immediately outside the inclusive range', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 50 }), (min, span) => {
        const max = min + span;
        const atMin = 'a'.repeat(min);
        const atMax = 'a'.repeat(max);
        const belowMin = 'a'.repeat(min - 1);
        const aboveMax = 'a'.repeat(max + 1);

        expect(isStringLengthInRange(atMin, min, max)).toBe(true);
        expect(isStringLengthInRange(atMax, min, max)).toBe(true);
        expect(isStringLengthInRange(belowMin, min, max)).toBe(false);
        expect(isStringLengthInRange(aboveMax, min, max)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
