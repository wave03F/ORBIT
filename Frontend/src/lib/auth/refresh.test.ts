import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  refreshSession,
  registerTerminalHandler,
  __resetRefreshForTest,
} from "@/lib/auth/refresh";
import {
  applyAuthResponse,
  clearSession,
  getRefreshToken,
  REFRESH_TOKEN_KEY,
} from "@/lib/auth/session-store";
import type { AuthResponse } from "@/lib/auth/types";

function authEnvelope(auth: Partial<AuthResponse>) {
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        user: {},
        accessToken: auth.accessToken ?? "new-access",
        refreshToken: auth.refreshToken ?? "new-refresh",
        tokenType: "Bearer",
        accessExpiresIn: 900,
        refreshExpiresIn: 1209600,
      },
      meta: { requestId: "r" },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function errorEnvelope(code: string, status: number) {
  return new Response(
    JSON.stringify({ success: false, error: { code, message: "x" }, meta: { requestId: "r" } }),
    { status, headers: { "content-type": "application/json" } },
  );
}

describe("refreshSession (single-flight)", () => {
  beforeEach(() => {
    __resetRefreshForTest();
    clearSession();
    window.localStorage.setItem(REFRESH_TOKEN_KEY, "seed-refresh");
    vi.restoreAllMocks();
  });
  afterEach(() => {
    clearSession();
    __resetRefreshForTest();
  });

  it("dedups concurrent calls into a single POST /auth/refresh", async () => {
    const fetchMock = vi.fn().mockResolvedValue(authEnvelope({ accessToken: "A1" }));
    vi.stubGlobal("fetch", fetchMock);

    const [a, b, c] = await Promise.all([
      refreshSession(),
      refreshSession(),
      refreshSession(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.accessToken).toBe("A1");
    expect(b).toBe(a);
    expect(c).toBe(a);
    // New tokens are persisted.
    expect(getRefreshToken()).toBe("new-refresh");
  });

  it("fires the terminal handler once and clears the session on INVALID_REFRESH_TOKEN", async () => {
    const terminal = vi.fn();
    registerTerminalHandler(terminal);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorEnvelope("INVALID_REFRESH_TOKEN", 401)),
    );

    const results = await Promise.allSettled([
      refreshSession(),
      refreshSession(),
    ]);

    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(terminal).toHaveBeenCalledTimes(1);
    expect(getRefreshToken()).toBeNull();
  });

  it("rejects and terminates immediately when no refresh token exists", async () => {
    clearSession(); // removes the seeded token
    const terminal = vi.fn();
    registerTerminalHandler(terminal);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshSession()).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(terminal).toHaveBeenCalledTimes(1);
  });

  it("allows a fresh refresh after a prior success (in-flight cleared)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(authEnvelope({ accessToken: "A1" }))
      .mockResolvedValueOnce(authEnvelope({ accessToken: "A2" }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await refreshSession();
    const second = await refreshSession();
    expect(first.accessToken).toBe("A1");
    expect(second.accessToken).toBe("A2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("session-store applyAuthResponse", () => {
  beforeEach(() => clearSession());

  it("persists the refresh token and sets the presence cookie", () => {
    applyAuthResponse({
      user: {} as never,
      accessToken: "a",
      refreshToken: "r",
      tokenType: "Bearer",
      accessExpiresIn: 1,
      refreshExpiresIn: 1,
    });
    expect(getRefreshToken()).toBe("r");
    expect(document.cookie).toContain("orbit_session=1");
  });
});
