import type { Role } from '../contracts/request-context';

/** Operations whose role/resource scope is fixed by the ORBIT contract. */
export type ScopedOperation =
  | 'PROFILE_SELF'
  | 'CUSTOMER_ADMIN'
  | 'COURIER_ADMIN'
  | 'SHIPMENT_CREATE'
  | 'SHIPMENT_LIST'
  | 'SHIPMENT_DETAIL'
  | 'SHIPMENT_PATCH'
  | 'MANUAL_EVENT'
  | 'ASSIGNMENT_MUTATE'
  | 'EXACT_LOCATION_READ'
  | 'EXACT_LOCATION_WRITE'
  | 'QR_GENERATE'
  | 'QR_RESOLVE'
  | 'AI_SUMMARY'
  | 'ADMIN_ONLY';

export interface ResourceFacts {
  readonly exists: boolean;
  readonly isOwner: boolean;
  readonly hasActiveAssignment: boolean;
  readonly hasHistoricalAssignment: boolean;
}

export type ScopeDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly disclosure: 'FORBIDDEN' | 'RESOURCE_NOT_FOUND' };

/**
 * Pure role/resource authorization matrix. Individual resources outside
 * CUSTOMER/COURIER scope deliberately return RESOURCE_NOT_FOUND, while a safe
 * endpoint-level role mismatch returns FORBIDDEN.
 */
export function decideResourceScope(
  role: Role,
  operation: ScopedOperation,
  facts: ResourceFacts,
): ScopeDecision {
  switch (operation) {
    case 'PROFILE_SELF':
      return allow();
    case 'CUSTOMER_ADMIN':
    case 'COURIER_ADMIN':
    case 'ASSIGNMENT_MUTATE':
    case 'ADMIN_ONLY':
      return role === 'ADMIN' ? allow() : forbidden();
    case 'SHIPMENT_CREATE':
      return role === 'CUSTOMER' ? allow() : forbidden();
    case 'SHIPMENT_LIST':
      return allow();
    case 'SHIPMENT_DETAIL':
    case 'QR_GENERATE':
      return individual(
        facts.exists &&
          (role === 'ADMIN' ||
            (role === 'CUSTOMER' && facts.isOwner) ||
            (role === 'COURIER' && facts.hasActiveAssignment)),
        role,
      );
    case 'SHIPMENT_PATCH':
      return individual(
        facts.exists && (role === 'ADMIN' || (role === 'CUSTOMER' && facts.isOwner)),
        role,
      );
    case 'MANUAL_EVENT':
    case 'EXACT_LOCATION_WRITE':
      if (role === 'CUSTOMER') return forbidden();
      return individual(
        facts.exists && (role === 'ADMIN' || (role === 'COURIER' && facts.hasActiveAssignment)),
        role,
      );
    case 'EXACT_LOCATION_READ':
      return individual(
        facts.exists &&
          (role === 'ADMIN' ||
            (role === 'CUSTOMER' && facts.isOwner) ||
            (role === 'COURIER' && facts.hasActiveAssignment)),
        role,
      );
    case 'QR_RESOLVE':
      if (role === 'CUSTOMER') return forbidden();
      return individual(
        facts.exists && (role === 'ADMIN' || (role === 'COURIER' && facts.hasActiveAssignment)),
        role,
      );
    case 'AI_SUMMARY':
      return individual(
        facts.exists &&
          (role === 'ADMIN' ||
            (role === 'CUSTOMER' && facts.isOwner) ||
            (role === 'COURIER' && (facts.hasActiveAssignment || facts.hasHistoricalAssignment))),
        role,
      );
  }
}

function individual(allowed: boolean, role: Role): ScopeDecision {
  if (allowed) return allow();
  return role === 'ADMIN' ? { allowed: false, disclosure: 'RESOURCE_NOT_FOUND' } : notFound();
}

function allow(): ScopeDecision {
  return { allowed: true };
}
function forbidden(): ScopeDecision {
  return { allowed: false, disclosure: 'FORBIDDEN' };
}
function notFound(): ScopeDecision {
  return { allowed: false, disclosure: 'RESOURCE_NOT_FOUND' };
}
