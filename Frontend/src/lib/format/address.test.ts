import { describe, it, expect } from "vitest";
import { renderAddress, isFullAddress } from "@/lib/format/address";
import type {
  AddressValueView,
  RedactedAddressView,
} from "@/lib/shipments/types";

const full: AddressValueView = {
  contactName: "Ada Lovelace",
  contactPhone: "+15551234567",
  line1: "1 Analytical Ave",
  line2: "Suite 2",
  city: "London",
  stateOrProvince: "England",
  postalCode: "EC1A",
  countryCode: "GB",
  instructions: "Ring twice",
};

const redacted: RedactedAddressView = {
  city: "London",
  stateOrProvince: "England",
  postalCode: "EC1A",
  countryCode: "GB",
};

describe("renderAddress (design §11, shape-not-role)", () => {
  it("detects a full address by contactName presence", () => {
    expect(isFullAddress(full)).toBe(true);
    expect(isFullAddress(redacted)).toBe(false);
  });

  it("renders all fields for a full address", () => {
    const r = renderAddress(full);
    expect(r.full).toBe(true);
    expect(r.contactName).toBe("Ada Lovelace");
    expect(r.line1).toBe("1 Analytical Ave");
    expect(r.instructions).toBe("Ring twice");
    expect(r.city).toBe("London");
  });

  it("renders only locality + postal for a redacted address", () => {
    const r = renderAddress(redacted);
    expect(r.full).toBe(false);
    expect(r.contactName).toBeUndefined();
    expect(r.line1).toBeUndefined();
    expect(r.instructions).toBeUndefined();
    expect(r.city).toBe("London");
    expect(r.postalCode).toBe("EC1A");
    expect(r.countryCode).toBe("GB");
  });

  it("never synthesizes contact fields from a redacted shape", () => {
    const r = renderAddress(redacted);
    expect("contactPhone" in r && r.contactPhone !== undefined).toBe(false);
  });
});
