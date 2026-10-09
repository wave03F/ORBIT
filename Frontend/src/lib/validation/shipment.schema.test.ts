import { describe, it, expect } from "vitest";
import {
  addressValueSchema,
  packageValueSchema,
  shipmentCreateRequestSchema,
  shipmentPatchRequestSchema,
} from "@/lib/validation/shipment.schema";
import { shipmentStatusRequestSchema } from "@/lib/validation/shipment-status.schema";

const validAddress = {
  contactName: "Ada",
  contactPhone: "+15551234567",
  line1: "1 Main St",
  city: "Metropolis",
  stateOrProvince: "NY",
  postalCode: "10001",
  countryCode: "us",
};

const validPackage = {
  description: "Books",
  weightGrams: 500,
  lengthMm: 300,
  widthMm: 200,
  heightMm: 100,
  declaredValueCents: 1999,
  currency: "usd",
};

describe("addressValueSchema", () => {
  it("accepts a valid address and uppercases the country code", () => {
    const parsed = addressValueSchema.parse(validAddress);
    expect(parsed.countryCode).toBe("US");
  });

  it("rejects a non-E.164 contact phone", () => {
    expect(
      addressValueSchema.safeParse({ ...validAddress, contactPhone: "5551234" })
        .success,
    ).toBe(false);
  });

  it("rejects line1 over 200 chars", () => {
    expect(
      addressValueSchema.safeParse({ ...validAddress, line1: "x".repeat(201) })
        .success,
    ).toBe(false);
  });
});

describe("packageValueSchema boundaries", () => {
  it("accepts valid values and uppercases currency", () => {
    expect(packageValueSchema.parse(validPackage).currency).toBe("USD");
  });

  it("rejects weightGrams below 1 and above 100000", () => {
    expect(
      packageValueSchema.safeParse({ ...validPackage, weightGrams: 0 }).success,
    ).toBe(false);
    expect(
      packageValueSchema.safeParse({ ...validPackage, weightGrams: 100001 })
        .success,
    ).toBe(false);
  });

  it("rejects a dimension above 3000mm", () => {
    expect(
      packageValueSchema.safeParse({ ...validPackage, lengthMm: 3001 }).success,
    ).toBe(false);
  });

  it("rejects a non-integer weight", () => {
    expect(
      packageValueSchema.safeParse({ ...validPackage, weightGrams: 1.5 }).success,
    ).toBe(false);
  });
});

describe("shipmentCreateRequestSchema", () => {
  const valid = {
    serviceLevel: "STANDARD" as const,
    package: validPackage,
    pickupAddress: validAddress,
    deliveryAddress: { ...validAddress, line1: "2 Other St" },
  };

  it("accepts a complete create request", () => {
    expect(shipmentCreateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects an unknown top-level field (strict allowlist)", () => {
    expect(
      shipmentCreateRequestSchema.safeParse({ ...valid, customerId: "x" })
        .success,
    ).toBe(false);
  });

  it("rejects a missing address", () => {
    const { pickupAddress: _omit, ...rest } = valid;
    void _omit;
    expect(shipmentCreateRequestSchema.safeParse(rest).success).toBe(false);
  });
});

describe("shipmentPatchRequestSchema", () => {
  it("requires at least one editable field besides version", () => {
    expect(
      shipmentPatchRequestSchema.safeParse({ version: 1 }).success,
    ).toBe(false);
    expect(
      shipmentPatchRequestSchema.safeParse({ version: 1, serviceLevel: "EXPRESS" })
        .success,
    ).toBe(true);
  });
});

describe("shipmentStatusRequestSchema (discriminated union)", () => {
  it("accepts CANCELLED with reasonCode and uppercases it", () => {
    const parsed = shipmentStatusRequestSchema.parse({
      status: "CANCELLED",
      version: 2,
      reasonCode: "damaged",
    });
    expect(parsed.status).toBe("CANCELLED");
    expect((parsed as { reasonCode?: string }).reasonCode).toBe("DAMAGED");
  });

  it("accepts DELIVERED with deliveredTo", () => {
    expect(
      shipmentStatusRequestSchema.safeParse({
        status: "DELIVERED",
        version: 1,
        deliveredTo: "Front desk",
      }).success,
    ).toBe(true);
  });

  it("rejects ASSIGNED as a transition target", () => {
    expect(
      shipmentStatusRequestSchema.safeParse({ status: "ASSIGNED", version: 1 })
        .success,
    ).toBe(false);
  });

  it("accepts CONFIRMED with just status + version", () => {
    expect(
      shipmentStatusRequestSchema.safeParse({ status: "CONFIRMED", version: 1 })
        .success,
    ).toBe(true);
  });
});
