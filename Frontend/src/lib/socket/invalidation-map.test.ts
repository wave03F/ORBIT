import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  applyStatusUpdated,
  applyAssignmentUpdated,
  applyLocationUpdated,
  applyNotificationCreated,
} from "@/lib/socket/invalidation-map";
import { shipmentKeys, notificationKeys } from "@/lib/api/query-keys";
import type { ShipmentDetailView } from "@/lib/shipments/types";

const SID = "ship-1";

function seedDetail(qc: QueryClient, partial: Partial<ShipmentDetailView>) {
  qc.setQueryData(shipmentKeys.detail(SID), {
    id: SID,
    status: "CONFIRMED",
    version: 1,
    currentCourier: null,
    ...partial,
  } as ShipmentDetailView);
}

describe("invalidation map", () => {
  let qc: QueryClient;
  beforeEach(() => {
    qc = new QueryClient();
  });

  it("status-updated patches status + version and invalidates tracking + lists", () => {
    seedDetail(qc, {});
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    applyStatusUpdated(qc, { shipmentId: SID, status: "PICKED_UP", version: 2 });

    const detail = qc.getQueryData<ShipmentDetailView>(shipmentKeys.detail(SID));
    expect(detail?.status).toBe("PICKED_UP");
    expect(detail?.version).toBe(2);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: shipmentKeys.tracking(SID),
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: shipmentKeys.all });
  });

  it("assignment-updated patches currentCourier + version and invalidates assignments", () => {
    seedDetail(qc, {});
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const courier = { id: "c1" };
    applyAssignmentUpdated(qc, {
      shipmentId: SID,
      currentCourier: courier,
      version: 3,
    });
    const detail = qc.getQueryData<ShipmentDetailView>(shipmentKeys.detail(SID));
    expect(detail?.currentCourier).toEqual(courier);
    expect(detail?.version).toBe(3);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: shipmentKeys.assignments(SID),
    });
  });

  it("location-updated writes the exact location view directly (no refetch)", () => {
    const location = {
      latitude: 1,
      longitude: 2,
      accuracyMeters: 5,
      headingDegrees: null,
      speedMetersPerSecond: null,
      recordedAt: "2026-10-07T00:00:00.000Z",
    };
    applyLocationUpdated(qc, { shipmentId: SID, location });
    expect(qc.getQueryData(shipmentKeys.location(SID))).toEqual(location);
  });

  it("notification-created invalidates unread count + list", () => {
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    applyNotificationCreated(qc, {});
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: notificationKeys.unreadCount(),
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: notificationKeys.list(),
    });
  });

  it("status-updated is a no-op on an unseeded detail (does not create one)", () => {
    applyStatusUpdated(qc, { shipmentId: SID, status: "DELIVERED", version: 9 });
    expect(qc.getQueryData(shipmentKeys.detail(SID))).toBeUndefined();
  });
});
