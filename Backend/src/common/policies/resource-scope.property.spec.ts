import fc from 'fast-check';
import type { Role } from '../contracts/request-context';
import { decideResourceScope, ResourceFacts, ScopedOperation } from './resource-scope.policy';

const roles: Role[] = ['CUSTOMER', 'COURIER', 'ADMIN'];
const operations: ScopedOperation[] = [
  'PROFILE_SELF',
  'CUSTOMER_ADMIN',
  'COURIER_ADMIN',
  'SHIPMENT_CREATE',
  'SHIPMENT_LIST',
  'SHIPMENT_DETAIL',
  'SHIPMENT_PATCH',
  'MANUAL_EVENT',
  'ASSIGNMENT_MUTATE',
  'EXACT_LOCATION_READ',
  'EXACT_LOCATION_WRITE',
  'QR_GENERATE',
  'QR_RESOLVE',
  'AI_SUMMARY',
  'ADMIN_ONLY',
];

function referenceAllowed(role: Role, operation: ScopedOperation, f: ResourceFacts): boolean {
  if (operation === 'PROFILE_SELF' || operation === 'SHIPMENT_LIST') return true;
  if (
    operation === 'CUSTOMER_ADMIN' ||
    operation === 'COURIER_ADMIN' ||
    operation === 'ASSIGNMENT_MUTATE' ||
    operation === 'ADMIN_ONLY'
  )
    return role === 'ADMIN';
  if (operation === 'SHIPMENT_CREATE') return role === 'CUSTOMER';
  if (!f.exists) return false;
  if (role === 'ADMIN') return true;
  if (operation === 'SHIPMENT_PATCH') return role === 'CUSTOMER' && f.isOwner;
  if (operation === 'MANUAL_EVENT' || operation === 'EXACT_LOCATION_WRITE') {
    return role === 'COURIER' && f.hasActiveAssignment;
  }
  if (operation === 'QR_RESOLVE') return role === 'COURIER' && f.hasActiveAssignment;
  if (operation === 'AI_SUMMARY') {
    return role === 'CUSTOMER' ? f.isOwner : f.hasActiveAssignment || f.hasHistoricalAssignment;
  }
  return role === 'CUSTOMER' ? f.isOwner : f.hasActiveAssignment;
}

/** Feature: orbit-backend, Property 5: Authorization equals the declared role/resource matrix */
describe('Feature: orbit-backend, Property 5: Authorization equals the declared role/resource matrix', () => {
  it('grants exactly the reference combinations and denials are pure', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...roles),
        fc.constantFrom(...operations),
        fc.record({
          exists: fc.boolean(),
          isOwner: fc.boolean(),
          hasActiveAssignment: fc.boolean(),
          hasHistoricalAssignment: fc.boolean(),
        }),
        (role, operation, facts) => {
          const before = JSON.stringify(facts);
          const decision = decideResourceScope(role, operation, facts);
          expect(decision.allowed).toBe(referenceAllowed(role, operation, facts));
          expect(JSON.stringify(facts)).toBe(before);
          if (!decision.allowed) {
            expect(['FORBIDDEN', 'RESOURCE_NOT_FOUND']).toContain(decision.disclosure);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
