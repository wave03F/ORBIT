import { apiBaseUrl } from "@/lib/config/runtime";
import {
  applyAuthResponse,
  clearSession,
  getRefreshToken,
} from "@/lib/auth/session-store";
import { ApiError } from "@/lib/errors/api-error";
import type { AuthResponse } from "@/lib/auth/types";

/**
 * Single-flight refresh (design.md §5.2). Concurrent 401s share one in-flight
 * `POST /auth/refresh` promise; each caller awaits the same promise and
 * retries once with the new token. A terminal failure (no refresh token, or
 * the refresh call itself returns `INVALID_REFRESH_TOKEN`) clears the session
 * and triggers the registered logout handler exactly once.
 */

let inFlight: Promise<AuthResponse> | null = null;

/** Logout side-effect (socket disconnect + redirect), registered by the app. */
type TerminalHandler = () => void;
let onTerminal: TerminalHandler | null = null;

export function registerTerminalHandler(handler: TerminalHandler): void {
  onTerminal = handler;
}

async function callRefresh(refreshToken: string): Promise<AuthResponse> {
  const response = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  const text = await response.text();
  const payload = text ? (JSON.parse(text) as unknown) : null;
  if (
    !response.ok ||
    (payload as { success?: boolean } | null)?.success === false
  ) {
    const code = (payload as { error?: { code?: string } } | null)?.error?.code;
    throw new ApiError({
      code: code === "INVALID_REFRESH_TOKEN" ? "INVALID_REFRESH_TOKEN" : "INVALID_TOKEN",
      message: "Refresh failed",
      status: response.status,
    });
  }
  return (payload as { data: AuthResponse }).data;
}

/** Terminal cleanup: clear session and fire the logout handler once. */
function terminate(): void {
  clearSession();
  onTerminal?.();
}

/**
 * Perform (or join) the single-flight refresh. Resolves with the new
 * AuthResponse on success. Throws (after terminating the session) when no
 * refresh is possible.
 */
export function refreshSession(): Promise<AuthResponse> {
  if (inFlight) return inFlight;

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    terminate();
    return Promise.reject(
      new ApiError({ code: "INVALID_REFRESH_TOKEN", message: "No session" }),
    );
  }

  inFlight = callRefresh(refreshToken)
    .then((auth) => {
      applyAuthResponse(auth);
      return auth;
    })
    .catch((error: unknown) => {
      terminate();
      throw error;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

/** Reset in-flight state (test isolation). */
export function __resetRefreshForTest(): void {
  inFlight = null;
}
