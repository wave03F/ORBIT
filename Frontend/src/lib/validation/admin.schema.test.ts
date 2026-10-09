import { describe, it, expect } from "vitest";
import {
  userStatusRequestSchema,
  analyticsQuerySchema,
  MAX_INTERVAL_DAYS,
} from "@/lib/validation/admin.schema";
import {
  assignRequestSchema,
  reassignRequestSchema,
} from "@/lib/validation/assignment.schema";
import { manualEventRequestSchema } from "@/lib/validation/event.schema";

const UUID = "11111111-1111-4111-8111-111111111111";

describe("userStatusRequestSchema", () => {
  it("accepts exactly { isActive: boolean }", () => {
    expect(userStatusRequestSchema.safeParse({ isActive: false }).success).toBe(
      true,
    );
    expect(userStatusRequestSchema.safeParse({}).success).toBe(false);
    expect(
      userStatusRequestSchema.safeParse({ isActive: true, extra: 1 }).success,
    ).toBe(false);
  });
});

describe("analyticsQuerySchema interval refine", () => {
  it("accepts an interval within the 366-day limit", () => {
    expect(
      analyticsQuerySchema.safeParse({
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-02-01T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rejects from not earlier than to", () => {
    expect(
      analyticsQuerySchema.safeParse({
        from: "2026-02-01T00:00:00.000Z",
        to: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it(`rejects an interval over ${MAX_INTERVAL_DAYS} days`, () => {
    expect(
      analyticsQuerySchema.safeParse({
        from: "2024-01-01T00:00:00.000Z",
        to: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("assignRequestSchema / reassignRequestSchema", () => {
  it("assign accepts courierId + version only", () => {
    expect(
      assignRequestSchema.safeParse({ courierId: UUID, version: 1 }).success,
    ).toBe(true);
    expect(
      assignRequestSchema.safeParse({ courierId: UUID, version: 1, reason: "x" })
        .success,
    ).toBe(false);
  });

  it("reassign requires a non-empty reason", () => {
    expect(
      reassignRequestSchema.safeParse({ courierId: UUID, version: 2 }).success,
    ).toBe(false);
    expect(
      reassignRequestSchema.safeParse({
        courierId: UUID,
        version: 2,
        reason: "Courier unavailable",
      }).success,
    ).toBe(true);
  });

  it("rejects a non-UUID courierId", () => {
    expect(
      assignRequestSchema.safeParse({ courierId: "nope", version: 1 }).success,
    ).toBe(false);
  });
});

describe("manualEventRequestSchema", () => {
  it("accepts a NOTE with description + visibility", () => {
    expect(
      manualEventRequestSchema.safeParse({
        type: "NOTE",
        description: "Left at reception",
        visibility: "PUBLIC",
      }).success,
    ).toBe(true);
  });

  it("rejects an occurredAt outside the window", () => {
    const longAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    expect(
      manualEventRequestSchema.safeParse({
        type: "NOTE",
        description: "x",
        visibility: "PUBLIC",
        occurredAt: longAgo,
      }).success,
    ).toBe(false);
  });

  it("accepts an occurredAt inside the window", () => {
    const recent = new Date(Date.now() - 60 * 1000).toISOString();
    expect(
      manualEventRequestSchema.safeParse({
        type: "EXCEPTION",
        description: "Delay",
        visibility: "INTERNAL",
        occurredAt: recent,
      }).success,
    ).toBe(true);
  });

  it("rejects an invalid type", () => {
    expect(
      manualEventRequestSchema.safeParse({
        type: "STATUS_CHANGED",
        description: "x",
        visibility: "PUBLIC",
      }).success,
    ).toBe(false);
  });
});
