/**
 * Transition reason enumerations and the permitted-transition computation,
 * mirrored from src/shipments/policies/lifecycle.policy.ts. Used by the
 * courier/admin status controls to offer exactly the targets and reason
 * codes the backend accepts (Requirement 7.1–7.6).
 */

import type { ShipmentStatus } from "@/lib/validation/shipment.schema";
import type { Role } from "@/lib/auth/types";

export const CANCELLATION_REASONS = [
  "CUSTOMER_REQUEST",
  "ADDRESS_ERROR",
  "DUPLICATE",
  "OPERATIONAL",
  "OTHER",
] as const;

export const DELIVERY_FAILURE_REASONS = [
  "RECIPIENT_UNAVAILABLE",
  "ADDRESS_NOT_FOUND",
  "ACCESS_BLOCKED",
  "DAMAGED",
  "OTHER",
] as const;

export const RETURN_REASONS = [
  "DELIVERY_ATTEMPTS_EXHAUSTED",
  "CUSTOMER_REFUSED",
  "DAMAGED",
  "OTHER",
] as const;

export function reasonDomainFor(target: ShipmentStatus): readonly string[] | null {
  switch (target) {
    case "CANCELLED":
      return CANCELLATION_REASONS;
    case "DELIVERY_FAILED":
      return DELIVERY_FAILURE_REASONS;
    case "RETURNED":
      return RETURN_REASONS;
    default:
      return null;
  }
}

interface MatrixEntry {
  from: ShipmentStatus;
  to: ShipmentStatus;
  actor: "OWNER_OR_ADMIN" | "ACTIVE_COURIER_OR_ADMIN" | "ADMIN_ONLY";
  operation: "STATUS" | "ASSIGNMENT";
}

/** The STATUS-route subset of the Lifecycle_Transition_Matrix. */
export const STATUS_MATRIX: MatrixEntry[] = [
  { from: "CREATED", to: "CONFIRMED", actor: "OWNER_OR_ADMIN", operation: "STATUS" },
  { from: "CREATED", to: "CANCELLED", actor: "OWNER_OR_ADMIN", operation: "STATUS" },
  { from: "CONFIRMED", to: "CANCELLED", actor: "OWNER_OR_ADMIN", operation: "STATUS" },
  { from: "ASSIGNED", to: "PICKED_UP", actor: "ACTIVE_COURIER_OR_ADMIN", operation: "STATUS" },
  { from: "ASSIGNED", to: "CANCELLED", actor: "ADMIN_ONLY", operation: "STATUS" },
  { from: "PICKED_UP", to: "IN_TRANSIT", actor: "ACTIVE_COURIER_OR_ADMIN", operation: "STATUS" },
  { from: "IN_TRANSIT", to: "OUT_FOR_DELIVERY", actor: "ACTIVE_COURIER_OR_ADMIN", operation: "STATUS" },
  { from: "OUT_FOR_DELIVERY", to: "DELIVERED", actor: "ACTIVE_COURIER_OR_ADMIN", operation: "STATUS" },
  { from: "OUT_FOR_DELIVERY", to: "DELIVERY_FAILED", actor: "ACTIVE_COURIER_OR_ADMIN", operation: "STATUS" },
  { from: "DELIVERY_FAILED", to: "OUT_FOR_DELIVERY", actor: "ADMIN_ONLY", operation: "STATUS" },
  { from: "DELIVERY_FAILED", to: "RETURNED", actor: "ADMIN_ONLY", operation: "STATUS" },
];

function actorAllowed(
  rule: MatrixEntry["actor"],
  role: Role,
  isActiveCourier: boolean,
): boolean {
  switch (rule) {
    case "ADMIN_ONLY":
      return role === "ADMIN";
    case "OWNER_OR_ADMIN":
      return role === "ADMIN" || role === "CUSTOMER";
    case "ACTIVE_COURIER_OR_ADMIN":
      return role === "ADMIN" || (role === "COURIER" && isActiveCourier);
  }
}

/**
 * The target statuses the given actor may transition a shipment to from its
 * current status via the STATUS route.
 */
export function permittedTransitions(
  from: ShipmentStatus,
  role: Role,
  isActiveCourier: boolean,
): ShipmentStatus[] {
  return STATUS_MATRIX.filter(
    (e) => e.from === from && actorAllowed(e.actor, role, isActiveCourier),
  ).map((e) => e.to);
}
