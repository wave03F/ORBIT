import { describe, it, expect } from "vitest";
import {
  shipmentKeys,
  notificationKeys,
  customerKeys,
} from "@/lib/api/query-keys";

describe("query-keys", () => {
  it("builds hierarchical shipment keys so partial invalidation is precise", () => {
    expect(shipmentKeys.all).toEqual(["shipments"]);
    expect(shipmentKeys.detail("abc")).toEqual([
      "shipments",
      "detail",
      "abc",
    ]);
    expect(shipmentKeys.list({ status: "DELIVERED" })).toEqual([
      "shipments",
      "list",
      { status: "DELIVERED" },
    ]);
    expect(shipmentKeys.tracking("abc")).toEqual([
      "shipments",
      "tracking",
      "abc",
    ]);
  });

  it("list keys default to an empty filter object", () => {
    expect(shipmentKeys.list()).toEqual(["shipments", "list", {}]);
    expect(customerKeys.list()).toEqual(["customers", "list", {}]);
  });

  it("detail keys share the resource prefix for broad invalidation", () => {
    const detail = shipmentKeys.detail("x");
    expect(detail[0]).toBe(shipmentKeys.all[0]);
  });

  it("notification unread-count has its own stable key", () => {
    expect(notificationKeys.unreadCount()).toEqual([
      "notifications",
      "unread-count",
    ]);
  });
});
