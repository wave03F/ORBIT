import { describe, it, expect } from "vitest";
import {
  permittedTransitions,
  reasonDomainFor,
  DELIVERY_FAILURE_REASONS,
  CANCELLATION_REASONS,
} from "@/lib/shipments/transitions";

describe("permittedTransitions", () => {
  it("lets an active courier move ASSIGNED → PICKED_UP", () => {
    expect(permittedTransitions("ASSIGNED", "COURIER", true)).toEqual([
      "PICKED_UP",
    ]);
  });

  it("gives an active courier DELIVERED and DELIVERY_FAILED from OUT_FOR_DELIVERY", () => {
    expect(
      permittedTransitions("OUT_FOR_DELIVERY", "COURIER", true).sort(),
    ).toEqual(["DELIVERED", "DELIVERY_FAILED"]);
  });

  it("offers nothing to a courier who is not the active courier", () => {
    expect(permittedTransitions("ASSIGNED", "COURIER", false)).toEqual([]);
  });

  it("lets a customer confirm or cancel from CREATED", () => {
    expect(permittedTransitions("CREATED", "CUSTOMER", false).sort()).toEqual([
      "CANCELLED",
      "CONFIRMED",
    ]);
  });

  it("lets a customer cancel from CONFIRMED but not confirm", () => {
    expect(permittedTransitions("CONFIRMED", "CUSTOMER", false)).toEqual([
      "CANCELLED",
    ]);
  });

  it("gives admin the admin-only reattempt and return from DELIVERY_FAILED", () => {
    expect(permittedTransitions("DELIVERY_FAILED", "ADMIN", false).sort()).toEqual(
      ["OUT_FOR_DELIVERY", "RETURNED"],
    );
  });

  it("offers nothing from a terminal status", () => {
    expect(permittedTransitions("DELIVERED", "ADMIN", false)).toEqual([]);
    expect(permittedTransitions("CANCELLED", "COURIER", true)).toEqual([]);
  });
});

describe("reasonDomainFor", () => {
  it("maps reason targets to their enumerations", () => {
    expect(reasonDomainFor("CANCELLED")).toBe(CANCELLATION_REASONS);
    expect(reasonDomainFor("DELIVERY_FAILED")).toBe(DELIVERY_FAILURE_REASONS);
    expect(reasonDomainFor("PICKED_UP")).toBeNull();
    expect(reasonDomainFor("DELIVERED")).toBeNull();
  });
});
