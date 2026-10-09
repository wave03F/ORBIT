import { describe, it, expect } from "vitest";
import { decodeAccessToken } from "@/lib/auth/jwt";

function makeToken(payload: Record<string, unknown>): string {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
}

describe("decodeAccessToken", () => {
  it("decodes sub/role/exp/tokenVersion from a valid token", () => {
    const token = makeToken({
      sub: "user-1",
      role: "ADMIN",
      exp: 1_900_000_000,
      tokenVersion: 3,
    });
    expect(decodeAccessToken(token)).toEqual({
      userId: "user-1",
      role: "ADMIN",
      tokenVersion: 3,
      exp: 1_900_000_000,
    });
  });

  it("returns null for a malformed token", () => {
    expect(decodeAccessToken("not-a-jwt")).toBeNull();
    expect(decodeAccessToken("a.b")).toBeNull();
  });

  it("returns null for an unknown role", () => {
    const token = makeToken({ sub: "u", role: "SUPERUSER", exp: 1 });
    expect(decodeAccessToken(token)).toBeNull();
  });

  it("returns null when required claims are missing", () => {
    const token = makeToken({ sub: "u" });
    expect(decodeAccessToken(token)).toBeNull();
  });

  it("defaults tokenVersion to 0 when absent but other claims valid", () => {
    const token = makeToken({ sub: "u", role: "CUSTOMER", exp: 5 });
    expect(decodeAccessToken(token)?.tokenVersion).toBe(0);
  });
});
