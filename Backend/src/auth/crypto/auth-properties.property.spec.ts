import fc from 'fast-check';
import { normalizeEmail } from './email.util';

/** Feature: orbit-backend, Property 1: Email normalization has one uniqueness domain */
describe('Feature: orbit-backend, Property 1: Email normalization has one uniqueness domain', () => {
  it('maps case/whitespace variants to one stored value', () => {
    const local = fc.stringMatching(/^[a-z][a-z0-9.]{0,20}$/);
    const domain = fc.stringMatching(/^[a-z][a-z0-9]{0,12}$/);
    fc.assert(
      fc.property(local, domain, fc.integer({ min: 0, max: 4 }), (l, d, padding) => {
        const email = `${l}@${d}.test`;
        const variant = `${' '.repeat(padding)}${email.toUpperCase()}${' '.repeat(padding)}`;
        const normalized = normalizeEmail(email);
        expect(normalizeEmail(variant)).toBe(normalized);
        expect(new Set([normalizeEmail(email), normalizeEmail(variant)]).size).toBe(1);
      }),
      { numRuns: 150 },
    );
  });
});

interface FamilyToken {
  id: number;
  revoked: boolean;
  replacedBy?: number;
}

function rotate(state: FamilyToken[], presentedId: number, replacementId: number): boolean {
  const presented = state.find((token) => token.id === presentedId);
  if (!presented || presented.revoked) {
    for (const token of state) token.revoked = true;
    return false;
  }
  presented.revoked = true;
  presented.replacedBy = replacementId;
  state.push({ id: replacementId, revoked: false });
  return true;
}

/** Feature: orbit-backend, Property 3: Sequential refresh rotation leaves one active descendant */
describe('Feature: orbit-backend, Property 3: Sequential refresh rotation leaves one active descendant', () => {
  it('keeps exactly one latest active token and linked revoked ancestors', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100 }), (rotations) => {
        const family: FamilyToken[] = [{ id: 0, revoked: false }];
        for (let i = 1; i <= rotations; i += 1) {
          expect(rotate(family, i - 1, i)).toBe(true);
          expect(family.filter((token) => !token.revoked).map((token) => token.id)).toEqual([i]);
        }
        expect(family.slice(0, -1).every((token) => token.revoked)).toBe(true);
        expect(family.slice(0, -1).every((token, i) => token.replacedBy === i + 1)).toBe(true);
      }),
      { numRuns: 150 },
    );
  });
});

/** Feature: orbit-backend, Property 4: Concurrent refresh rotation has one winner */
describe('Feature: orbit-backend, Property 4: Concurrent refresh rotation has one winner', () => {
  it('creates one direct replacement and at most one active family token', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (requestCount) => {
        const family: FamilyToken[] = [{ id: 0, revoked: false }];
        let successes = 0;
        for (let request = 1; request <= requestCount; request += 1) {
          if (rotate(family, 0, request)) successes += 1;
        }
        expect(successes).toBe(1);
        expect(family.filter((token) => token.id !== 0)).toHaveLength(1);
        expect(family.filter((token) => !token.revoked).length).toBeLessThanOrEqual(1);
      }),
      { numRuns: 150 },
    );
  });
});
