/**
 * Public tracking progress model — collapses the backend's ten shipment
 * statuses into four customer-friendly steps (Kerry-style), plus a special
 * terminal state for cancelled / failed / returned.
 */

export type ProgressStepKey =
  | "RECEIVED"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED";

export interface ProgressStep {
  key: ProgressStepKey;
  label: string;
}

export const PROGRESS_STEPS: ProgressStep[] = [
  { key: "RECEIVED", label: "Picked up" },
  { key: "IN_TRANSIT", label: "In transit" },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { key: "DELIVERED", label: "Delivered" },
];

/** Which step index a status maps to (0..3), or -1 for a special state. */
export function stepIndexForStatus(status: string): number {
  switch (status) {
    case "CREATED":
    case "CONFIRMED":
    case "ASSIGNED":
    case "PICKED_UP":
      return 0; // Received / picked up
    case "IN_TRANSIT":
      return 1;
    case "OUT_FOR_DELIVERY":
      return 2;
    case "DELIVERED":
      return 3;
    default:
      return -1; // CANCELLED / DELIVERY_FAILED / RETURNED
  }
}

export type SpecialState = "CANCELLED" | "DELIVERY_FAILED" | "RETURNED" | null;

export function specialStateForStatus(status: string): SpecialState {
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "DELIVERY_FAILED") return "DELIVERY_FAILED";
  if (status === "RETURNED") return "RETURNED";
  return null;
}

/** Short, friendly headline per status for the banner. */
export function statusHeadline(status: string): string {
  switch (status) {
    case "CREATED":
      return "Order received";
    case "CONFIRMED":
      return "Order confirmed";
    case "ASSIGNED":
      return "Courier assigned";
    case "PICKED_UP":
      return "Picked up";
    case "IN_TRANSIT":
      return "On its way";
    case "OUT_FOR_DELIVERY":
      return "Out for delivery";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    case "DELIVERY_FAILED":
      return "Delivery attempt failed";
    case "RETURNED":
      return "Returned to sender";
    default:
      return status.replace(/_/g, " ");
  }
}

/** Human date like "15 Jan 2025, 16:00" — no seconds, no AM/PM ambiguity. */
export function formatFriendlyDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
