import { describe, it, expect } from "vitest";
import { locationUpdateRequestSchema } from "@/lib/validation/location.schema";
import {
  courierAvailabilitySchema,
  courierCreateRequestSchema,
} from "@/lib/validation/courier.schema";

describe("locationUpdateRequestSchema", () => {
  const valid = {
    latitude: 13.75,
    longitude: 100.5,
    accuracyMeters: 12,
    recordedAt: "2026-10-07T04:00:00.000Z",
  };

  it("accepts a valid reading", () => {
    expect(locationUpdateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects latitude out of range", () => {
    expect(
      locationUpdateRequestSchema.safeParse({ ...valid, latitude: 91 }).success,
    ).toBe(false);
  });

  it("rejects longitude out of range", () => {
    expect(
      locationUpdateRequestSchema.safeParse({ ...valid, longitude: -181 }).success,
    ).toBe(false);
  });

  it("rejects headingDegrees of 360 (must be < 360)", () => {
    expect(
      locationUpdateRequestSchema.safeParse({ ...valid, headingDegrees: 360 })
        .success,
    ).toBe(false);
    expect(
      locationUpdateRequestSchema.safeParse({ ...valid, headingDegrees: 359.99 })
        .success,
    ).toBe(true);
  });

  it("rejects speed above 100 m/s", () => {
    expect(
      locationUpdateRequestSchema.safeParse({
        ...valid,
        speedMetersPerSecond: 101,
      }).success,
    ).toBe(false);
  });

  it("rejects an unknown field", () => {
    expect(
      locationUpdateRequestSchema.safeParse({ ...valid, altitude: 5 }).success,
    ).toBe(false);
  });
});

describe("courierAvailabilitySchema", () => {
  it("accepts exactly { isAvailable: boolean }", () => {
    expect(courierAvailabilitySchema.safeParse({ isAvailable: true }).success).toBe(
      true,
    );
    expect(courierAvailabilitySchema.safeParse({}).success).toBe(false);
    expect(
      courierAvailabilitySchema.safeParse({ isAvailable: true, extra: 1 }).success,
    ).toBe(false);
  });
});

describe("courierCreateRequestSchema", () => {
  const valid = {
    email: "c@orbit.local",
    password: "Str0ng!pass",
    firstName: "Cora",
    lastName: "Rider",
    phone: "+15551234567",
    employeeCode: "orb-c-abc123",
    vehicleType: "BICYCLE" as const,
  };

  it("accepts a valid courier and uppercases the employee code", () => {
    const parsed = courierCreateRequestSchema.parse(valid);
    expect(parsed.employeeCode).toBe("ORB-C-ABC123");
  });

  it("rejects an invalid employee code format", () => {
    expect(
      courierCreateRequestSchema.safeParse({ ...valid, employeeCode: "ABC" })
        .success,
    ).toBe(false);
  });

  it("rejects an unknown vehicle type", () => {
    expect(
      courierCreateRequestSchema.safeParse({ ...valid, vehicleType: "ROCKET" })
        .success,
    ).toBe(false);
  });
});
