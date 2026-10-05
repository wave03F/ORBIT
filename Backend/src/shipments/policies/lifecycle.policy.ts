import type { Role } from '../../common/contracts/request-context';

export type ShipmentStatusValue =
  | 'CREATED'
  | 'CONFIRMED'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'DELIVERY_FAILED'
  | 'RETURNED';

/** Terminal statuses have no outbound transition (glossary Terminal_Status). */
export const TERMINAL_STATUSES: readonly ShipmentStatusValue[] = [
  'DELIVERED',
  'CANCELLED',
  'RETURNED',
];

export const ACTIVE_DELIVERY_STATUSES: readonly ShipmentStatusValue[] = [
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
];

export const CANCELLATION_REASONS = [
  'CUSTOMER_REQUEST',
  'ADDRESS_ERROR',
  'DUPLICATE',
  'OPERATIONAL',
  'OTHER',
] as const;

export const DELIVERY_FAILURE_REASONS = [
  'RECIPIENT_UNAVAILABLE',
  'ADDRESS_NOT_FOUND',
  'ACCESS_BLOCKED',
  'DAMAGED',
  'OTHER',
] as const;

export const RETURN_REASONS = [
  'DELIVERY_ATTEMPTS_EXHAUSTED',
  'CUSTOMER_REFUSED',
  'DAMAGED',
  'OTHER',
] as const;

/** Which actors may drive a given source→target pair. */
type ActorRule = 'OWNER_OR_ADMIN' | 'ACTIVE_COURIER_OR_ADMIN' | 'ADMIN_ONLY';

interface MatrixEntry {
  readonly from: ShipmentStatusValue;
  readonly to: ShipmentStatusValue;
  readonly actor: ActorRule;
  /** Assignment-only transitions are never valid on the status route. */
  readonly operation: 'STATUS' | 'ASSIGNMENT';
}

/**
 * The exhaustive Lifecycle_Transition_Matrix. `CONFIRMED → ASSIGNED` is
 * reserved for the assignment route (Requirement 5.3.2).
 */
export const LIFECYCLE_MATRIX: readonly MatrixEntry[] = [
  { from: 'CREATED', to: 'CONFIRMED', actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
  { from: 'CREATED', to: 'CANCELLED', actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
  { from: 'CONFIRMED', to: 'ASSIGNED', actor: 'ADMIN_ONLY', operation: 'ASSIGNMENT' },
  { from: 'CONFIRMED', to: 'CANCELLED', actor: 'OWNER_OR_ADMIN', operation: 'STATUS' },
  { from: 'ASSIGNED', to: 'PICKED_UP', actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
  { from: 'ASSIGNED', to: 'CANCELLED', actor: 'ADMIN_ONLY', operation: 'STATUS' },
  { from: 'PICKED_UP', to: 'IN_TRANSIT', actor: 'ACTIVE_COURIER_OR_ADMIN', operation: 'STATUS' },
  {
    from: 'IN_TRANSIT',
    to: 'OUT_FOR_DELIVERY',
    actor: 'ACTIVE_COURIER_OR_ADMIN',
    operation: 'STATUS',
  },
  {
    from: 'OUT_FOR_DELIVERY',
    to: 'DELIVERED',
    actor: 'ACTIVE_COURIER_OR_ADMIN',
    operation: 'STATUS',
  },
  {
    from: 'OUT_FOR_DELIVERY',
    to: 'DELIVERY_FAILED',
    actor: 'ACTIVE_COURIER_OR_ADMIN',
    operation: 'STATUS',
  },
  { from: 'DELIVERY_FAILED', to: 'OUT_FOR_DELIVERY', actor: 'ADMIN_ONLY', operation: 'STATUS' },
  { from: 'DELIVERY_FAILED', to: 'RETURNED', actor: 'ADMIN_ONLY', operation: 'STATUS' },
];

export interface TransitionInput {
  readonly source: ShipmentStatusValue;
  readonly target: ShipmentStatusValue;
  readonly actor: Role;
  readonly isOwner: boolean;
  readonly isActiveCourier: boolean;
  readonly operation: 'STATUS' | 'ASSIGNMENT';
  readonly reasonCode?: string | null;
  readonly note?: string | null;
  readonly deliveredTo?: string | null;
}

export type TransitionDecision =
  | { readonly accepted: true }
  | {
      readonly accepted: false;
      readonly code: 'INVALID_TRANSITION' | 'VALIDATION_ERROR';
      readonly message: string;
      readonly field?: string;
    };

/** Reason enumeration applicable to a target, or null when none applies. */
export function reasonDomainFor(target: ShipmentStatusValue): readonly string[] | null {
  switch (target) {
    case 'CANCELLED':
      return CANCELLATION_REASONS;
    case 'DELIVERY_FAILED':
      return DELIVERY_FAILURE_REASONS;
    case 'RETURNED':
      return RETURN_REASONS;
    default:
      return null;
  }
}

/**
 * Decide whether a transition is accepted. Evaluation order inside this pure
 * function is: conditional-field rules (400) before matrix/actor rules (409),
 * matching the documented precedence for Status_Transition_Request
 * (Requirements 5.3.1–5.3.14).
 */
export function decideTransition(input: TransitionInput): TransitionDecision {
  const conditional = validateConditionalFields(input);
  if (conditional) {
    return conditional;
  }

  // Same-state targets and terminal sources are always invalid transitions.
  if (input.source === input.target) {
    return invalid('Target status equals the persisted status');
  }
  if (TERMINAL_STATUSES.includes(input.source)) {
    return invalid('Shipment is in a terminal status');
  }

  const entry = LIFECYCLE_MATRIX.find(
    (candidate) => candidate.from === input.source && candidate.to === input.target,
  );
  if (!entry) {
    return invalid('Transition is not permitted from the persisted status');
  }
  if (entry.operation !== input.operation) {
    return invalid('Transition requires a different operation');
  }
  if (!actorPermitted(entry.actor, input)) {
    return invalid('Actor is not permitted to perform this transition');
  }
  return { accepted: true };
}

function actorPermitted(rule: ActorRule, input: TransitionInput): boolean {
  switch (rule) {
    case 'ADMIN_ONLY':
      return input.actor === 'ADMIN';
    case 'OWNER_OR_ADMIN':
      return input.actor === 'ADMIN' || (input.actor === 'CUSTOMER' && input.isOwner);
    case 'ACTIVE_COURIER_OR_ADMIN':
      return input.actor === 'ADMIN' || (input.actor === 'COURIER' && input.isActiveCourier);
  }
}

/**
 * Conditional-field rules (Requirements 5.3.10–5.3.14): required reasons and
 * notes for reason targets, required deliveredTo for DELIVERED, and rejection
 * of fields supplied for a target that does not accept them.
 */
function validateConditionalFields(input: TransitionInput): TransitionDecision | null {
  const domain = reasonDomainFor(input.target);
  const reason = input.reasonCode ?? null;
  const note = input.note ?? null;
  const deliveredTo = input.deliveredTo ?? null;

  if (domain === null && reason !== null) {
    return validation('reasonCode is not applicable to this target status', 'reasonCode');
  }
  if (domain !== null) {
    if (reason === null) {
      return validation('reasonCode is required for this target status', 'reasonCode');
    }
    if (!domain.includes(reason)) {
      return validation('reasonCode is outside the target-specific enumeration', 'reasonCode');
    }
    if (reason === 'OTHER' && (note === null || note.trim().length === 0)) {
      return validation('note is required when reasonCode is OTHER', 'note');
    }
  }

  if (input.target === 'DELIVERED') {
    if (deliveredTo === null || deliveredTo.trim().length === 0) {
      return validation('deliveredTo is required when delivering', 'deliveredTo');
    }
  } else if (deliveredTo !== null) {
    return validation('deliveredTo is only applicable to DELIVERED', 'deliveredTo');
  }

  return null;
}

function invalid(message: string): TransitionDecision {
  return { accepted: false, code: 'INVALID_TRANSITION', message };
}

function validation(message: string, field: string): TransitionDecision {
  return { accepted: false, code: 'VALIDATION_ERROR', message, field };
}

/** Lifecycle timestamp column set by first arrival at each status. */
export const LIFECYCLE_TIMESTAMP_FIELD: Record<ShipmentStatusValue, string | null> = {
  CREATED: null,
  CONFIRMED: 'confirmedAt',
  ASSIGNED: 'assignedAt',
  PICKED_UP: 'pickedUpAt',
  IN_TRANSIT: 'inTransitAt',
  OUT_FOR_DELIVERY: 'outForDeliveryAt',
  DELIVERED: 'deliveredAt',
  CANCELLED: 'cancelledAt',
  DELIVERY_FAILED: 'deliveryFailedAt',
  RETURNED: 'returnedAt',
};

/** Human-readable event description derived from the target status. */
export function describeTransition(target: ShipmentStatusValue, note?: string | null): string {
  const base: Record<ShipmentStatusValue, string> = {
    CREATED: 'Shipment created',
    CONFIRMED: 'Shipment confirmed',
    ASSIGNED: 'Courier assigned',
    PICKED_UP: 'Shipment picked up',
    IN_TRANSIT: 'Shipment in transit',
    OUT_FOR_DELIVERY: 'Shipment out for delivery',
    DELIVERED: 'Shipment delivered',
    CANCELLED: 'Shipment cancelled',
    DELIVERY_FAILED: 'Delivery attempt failed',
    RETURNED: 'Shipment returned',
  };
  const trimmed = note?.trim();
  return trimmed ? `${base[target]}: ${trimmed}` : base[target];
}
