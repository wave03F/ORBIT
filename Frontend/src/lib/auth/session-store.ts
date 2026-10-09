import { decodeAccessToken, type DecodedPrincipal } from "@/lib/auth/jwt";
import type { AuthResponse } from "@/lib/auth/types";

/**
 * Session_Store (design.md §5.1). The Access_Token lives only in memory to
 * limit XSS exposure to the current tab's lifetime. The Refresh_Token is
 * persisted in `localStorage` so a reload does not force re-login (an
 * explicitly accepted tradeoff, §5.1), mirrored by a non-sensitive cookie
 * marker so Edge middleware can make a presence-only redirect decision
 * (§5.3) without reading the token value.
 */

const REFRESH_TOKEN_KEY = "orbit.refreshToken";
const PRESENCE_COOKIE = "orbit_session";

let accessToken: string | null = null;
let principal: DecodedPrincipal | null = null;
let accessExpiresAtMs: number | null = null;

type Listener = () => void;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getPrincipal(): DecodedPrincipal | null {
  return principal;
}

export function getAccessExpiresAtMs(): number | null {
  return accessExpiresAtMs;
}

export function isAuthenticated(): boolean {
  return accessToken !== null && principal !== null;
}

function setPresenceCookie(present: boolean): void {
  if (typeof document === "undefined") return;
  if (present) {
    // Session cookie (no Expires) — a presence marker, never the token value.
    document.cookie = `${PRESENCE_COOKIE}=1; Path=/; SameSite=Lax`;
  } else {
    document.cookie = `${PRESENCE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setRefreshToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) {
      window.localStorage.setItem(REFRESH_TOKEN_KEY, token);
      setPresenceCookie(true);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_KEY);
      setPresenceCookie(false);
    }
  } catch {
    /* storage unavailable (private mode) — in-memory session still works */
  }
}

/** Set only the in-memory access token (used by the refresh interceptor). */
export function setAccessToken(token: string | null): void {
  accessToken = token;
  if (token) {
    principal = decodeAccessToken(token);
    accessExpiresAtMs = principal ? principal.exp * 1000 : null;
  } else {
    principal = null;
    accessExpiresAtMs = null;
  }
  emit();
}

/** Apply a full AuthResponse (login/register/refresh success). */
export function applyAuthResponse(auth: AuthResponse): void {
  setRefreshToken(auth.refreshToken);
  setAccessToken(auth.accessToken);
}

/** Clear everything (logout / terminal refresh failure). */
export function clearSession(): void {
  accessToken = null;
  principal = null;
  accessExpiresAtMs = null;
  setRefreshToken(null);
  emit();
}

export { REFRESH_TOKEN_KEY, PRESENCE_COOKIE };
