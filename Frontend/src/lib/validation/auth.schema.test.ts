import { describe, it, expect } from "vitest";
import {
  registerRequestSchema,
  loginRequestSchema,
  passwordChangeRequestSchema,
} from "@/lib/validation/auth.schema";

describe("registerRequestSchema", () => {
  const valid = {
    email: "User@Example.com",
    password: "Str0ng!pass",
    firstName: "Ada",
    lastName: "Lovelace",
    phone: "+15551234567",
  };

  it("accepts a valid payload and normalizes the email", () => {
    const parsed = registerRequestSchema.parse(valid);
    expect(parsed.email).toBe("user@example.com");
  });

  it("rejects a weak password missing a symbol", () => {
    expect(
      registerRequestSchema.safeParse({ ...valid, password: "Str0ngpass" }).success,
    ).toBe(false);
  });

  it("does not trim the password (whitespace is significant)", () => {
    const parsed = registerRequestSchema.parse({
      ...valid,
      password: " Str0ng!pass ",
    });
    expect(parsed.password).toBe(" Str0ng!pass ");
  });

  it("rejects a non-E.164 phone", () => {
    expect(
      registerRequestSchema.safeParse({ ...valid, phone: "5551234567" }).success,
    ).toBe(false);
  });

  it("rejects unknown fields (strict allowlist)", () => {
    expect(
      registerRequestSchema.safeParse({ ...valid, role: "ADMIN" }).success,
    ).toBe(false);
  });

  it("allows an optional companyName", () => {
    expect(
      registerRequestSchema.safeParse({ ...valid, companyName: "Acme" }).success,
    ).toBe(true);
  });
});

describe("loginRequestSchema", () => {
  it("accepts a non-empty password up to 72 chars without the strong rule", () => {
    expect(
      loginRequestSchema.safeParse({ email: "a@b.co", password: "x" }).success,
    ).toBe(true);
  });

  it("rejects a password over 72 chars", () => {
    expect(
      loginRequestSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) })
        .success,
    ).toBe(false);
  });
});

describe("passwordChangeRequestSchema", () => {
  it("requires a strong new password", () => {
    expect(
      passwordChangeRequestSchema.safeParse({
        currentPassword: "whatever",
        newPassword: "weak",
      }).success,
    ).toBe(false);
    expect(
      passwordChangeRequestSchema.safeParse({
        currentPassword: "whatever",
        newPassword: "Str0ng!pass",
      }).success,
    ).toBe(true);
  });
});
