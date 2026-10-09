import type { QueryClient } from "@tanstack/react-query";
import { shipmentKeys, notificationKeys } from "@/lib/api/query-keys";
import type { ShipmentDetailView } from "@/lib/shipments/types";
import type { ExactLocationView } from "@/lib/validation/location.schema";

/**
 * The single table translating each of the four server events into TanStack
 * Query actions (design.md §6.5). Socket events only patch/invalidate the
 * cache — they never maintain a parallel store.
 */

interface StatusUpdatedPayload {
  shipmentId: string;
  status?: string;
  version?: number;
  [key: string]: unknown;
}

interface AssignmentUpdatedPayload {
  shipmentId: string;
  currentCourier?: unknown;
  version?: number;
}

interface LocationUpdatedPayload {
  shipmentId: string;
  location: ExactLocationView;
}

interface NotificationCreatedPayload {
  notification?: unknown;
}

export function applyStatusUpdated(
  queryClient: QueryClient,
  payload: StatusUpdatedPayload,
): void {
  const { shipmentId } = payload;
  queryClient.setQueryData<ShipmentDetailView>(
    shipmentKeys.detail(shipmentId),
    (prev) =>
      prev
        ? {
            ...prev,
            ...(payload.status ? { status: payload.status as ShipmentDetailView["status"] } : {}),
            ...(payload.version != null ? { version: payload.version } : {}),
          }
        : prev,
  );
  queryClient.invalidateQueries({ queryKey: shipmentKeys.tracking(shipmentId) });
  queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
}

export function applyAssignmentUpdated(
  queryClient: QueryClient,
  payload: AssignmentUpdatedPayload,
): void {
  const { shipmentId } = payload;
  queryClient.setQueryData<ShipmentDetailView>(
    shipmentKeys.detail(shipmentId),
    (prev) =>
      prev
        ? {
            ...prev,
            ...(payload.currentCourier !== undefined
              ? { currentCourier: payload.currentCourier as ShipmentDetailView["currentCourier"] }
              : {}),
            ...(payload.version != null ? { version: payload.version } : {}),
          }
        : prev,
  );
  queryClient.invalidateQueries({
    queryKey: shipmentKeys.assignments(shipmentId),
  });
}

export function applyLocationUpdated(
  queryClient: QueryClient,
  payload: LocationUpdatedPayload,
): void {
  queryClient.setQueryData(
    shipmentKeys.location(payload.shipmentId),
    payload.location,
  );
}

export function applyNotificationCreated(
  queryClient: QueryClient,
  _payload: NotificationCreatedPayload,
): void {
  // Prepend handled by the notifications view when loaded; the unread-count
  // invalidation is the correctness backstop (design.md §6.5).
  queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount() });
  queryClient.invalidateQueries({ queryKey: notificationKeys.list() });
}
