import type { Role } from "@/lib/auth/types";

/**
 * Decode-only JWT helper (design.md §5, `lib/auth/jwt.ts`). The client never
 * verifies the token's signature — the backend is authoritative — it only
 * reads the claims it needs to render role-appropriate UI and schedule the
 * proactive refresh. Mirrors the backend's AccessTokenClaims shape
 * (src/auth/jwt/jwt.types.ts): `sub`, `role`, `exp`, `tokenVersion`.
 */

export interface DecodedPrincipal {
  userId: string;
  role: Role;
  tokenVersion: number;
  /** Expiry as epoch seconds. */
  exp: number;
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const base64 = padded + pad;
  if (typeof atob === "function") {
    return decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
        .join(""),
    );
  }
  // Node fallback (tests/SSR).
  return Buffer.from(base64, "base64").toString("utf8");
}

const ROLES = new Set<Role>(["CUSTOMER", "COURIER", "ADMIN"]);

/**
 * Decode an access token's payload. Returns null if the token is malformed
 * or missing the required claims — the caller treats that as "no session".
 */
export function decodeAccessToken(token: string): DecodedPrincipal | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(base64UrlDecode(parts[1])) as Record<string, unknown>;
  } catch {
    return null;
  }
  const sub = payload.sub;
  const role = payload.role;
  const exp = payload.exp;
  const tokenVersion = payload.tokenVersion;
  if (
    typeof sub !== "string" ||
    typeof role !== "string" ||
    !ROLES.has(role as Role) ||
    typeof exp !== "number"
  ) {
    return null;
  }
  return {
    userId: sub,
    role: role as Role,
    tokenVersion: typeof tokenVersion === "number" ? tokenVersion : 0,
    exp,
  };
}
