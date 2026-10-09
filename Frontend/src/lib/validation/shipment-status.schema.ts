import { z } from "zod";
import { safeText } from "./primitives";
import { SHIPMENT_STATUSES } from "./shipment.schema";

/**
 * Status_Transition_Request (design.md §8.2). Mirrors
 * src/shipments/dto/shipment.dto.ts `StatusTransitionRequestDto`: `status`
 * and `version` are always required; `reasonCode`, `note`, and `deliveredTo`
 * are the three optional conditional fields.
 *
 * Modeled as a discriminated union over the target status so each branch can
 * encode exactly the conditional-field rule from Requirement 7.2–7.4 without
 * offering a combination the backend would reject. `ASSIGNED` is excluded as
 * a target (rejected by the lifecycle policy, Requirement 5.3.2).
 *
 * reasonCode is uppercased ≤40 chars; note is Safe_Text 1–500; deliveredTo is
 * 1–100 chars.
 */

const reasonCode = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(40);
const note = safeText(1, 500);
const deliveredTo = z.string().trim().min(1).max(100);

const versioned = { version: z.number().int().min(1) };

/** Target statuses a transition request may carry (ASSIGNED excluded). */
const TRANSITION_TARGETS = SHIPMENT_STATUSES.filter(
  (s) => s !== "ASSIGNED",
) as Exclude<(typeof SHIPMENT_STATUSES)[number], "ASSIGNED">[];

/**
 * DELIVERED allows deliveredTo (recipient) + optional note.
 * DELIVERY_FAILED / CANCELLED / RETURNED allow reasonCode + optional note.
 * All other targets allow an optional note only. Every branch requires
 * status + version.
 */
function branch(status: (typeof TRANSITION_TARGETS)[number]) {
  const base = { status: z.literal(status), ...versioned };
  switch (status) {
    case "DELIVERED":
      return z
        .object({ ...base, deliveredTo: deliveredTo.optional(), note: note.optional() })
        .strict();
    case "DELIVERY_FAILED":
    case "CANCELLED":
    case "RETURNED":
      return z
        .object({ ...base, reasonCode: reasonCode.optional(), note: note.optional() })
        .strict();
    default:
      return z.object({ ...base, note: note.optional() }).strict();
  }
}

export const shipmentStatusRequestSchema = z.discriminatedUnion(
  "status",
  TRANSITION_TARGETS.map(branch) as unknown as [
    ReturnType<typeof branch>,
    ...ReturnType<typeof branch>[],
  ],
);

export type ShipmentStatusRequest = z.infer<typeof shipmentStatusRequestSchema>;

/** Cancel is a CANCELLED transition; this is the customer-facing shape. */
export const shipmentCancelSchema = z
  .object({
    version: z.number().int().min(1),
    reasonCode: reasonCode.optional(),
    note: note.optional(),
  })
  .strict();

export type ShipmentCancel = z.infer<typeof shipmentCancelSchema>;
