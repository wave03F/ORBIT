import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiRequest, apiRequestBlob } from "@/lib/api/client";
import { ApiError, isApiError } from "@/lib/errors/api-error";
import { setAccessToken, clearSession } from "@/lib/auth/session-store";

/** Run a call expected to reject and return the thrown ApiError, typed. */
async function catchApiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
    throw new Error("expected the request to throw");
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return e;
  }
}

function jsonResponse(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
  const headers = new Headers(init?.headers);
  return new Response(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers,
  });
}

describe("apiRequest", () => {
  beforeEach(() => {
    clearSession();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    clearSession();
  });

  it("parses a Success_Envelope and returns its data", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { id: "s1", status: "CONFIRMED" },
        meta: { requestId: "req-1" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const data = await apiRequest<{ id: string; status: string }>("/shipments/s1", {
      method: "GET",
    });
    expect(data).toEqual({ id: "s1", status: "CONFIRMED" });
  });

  it("drops undefined/null query params and keeps the rest", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: [], meta: { requestId: "r" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/shipments", {
      method: "GET",
      query: { status: "DELIVERED", page: 2, courierId: undefined, note: null },
    });
    const calledUrl = fetchMock.mock.calls[0][0] as string;
    expect(calledUrl).toContain("status=DELIVERED");
    expect(calledUrl).toContain("page=2");
    expect(calledUrl).not.toContain("courierId");
    expect(calledUrl).not.toContain("note");
  });

  it("throws a typed ApiError on an Error_Envelope with the stable code", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Some fields need correction.",
            details: { email: "invalid" },
          },
          meta: { requestId: "req-err" },
        },
        { status: 400 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const err = await catchApiError(
      apiRequest("/shipments", { method: "POST", body: {} }),
    );
    expect(isApiError(err)).toBe(true);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("Some fields need correction.");
    expect(err.details).toEqual({ email: "invalid" });
    expect(err.requestId).toBe("req-err");
    expect(err.status).toBe(400);
  });

  it("maps an unknown error code to INTERNAL_ERROR", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: "WAT", message: "x" }, meta: { requestId: "r" } },
        { status: 500 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const err = await catchApiError(apiRequest("/x", { method: "GET" }));
    expect(err.code).toBe("INTERNAL_ERROR");
  });

  it("parses Retry-After seconds into the ApiError for RATE_LIMITED", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, error: { code: "RATE_LIMITED", message: "slow down" }, meta: { requestId: "r" } },
        { status: 429, headers: { "Retry-After": "30" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const err = await catchApiError(
      apiRequest("/auth/login", { method: "POST", body: {} }),
    );
    expect(err.code).toBe("RATE_LIMITED");
    expect(err.retryAfterSeconds).toBe(30);
  });

  it("attaches the bearer token for authenticated paths", async () => {
    setAccessToken("tok-123");
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: {}, meta: { requestId: "r" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/shipments", { method: "GET" });
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer tok-123");
  });

  it("omits the bearer token for no-auth paths", async () => {
    setAccessToken("tok-123");
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: {}, meta: { requestId: "r" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/auth/login", { method: "POST", body: { email: "a" } });
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get("Authorization")).toBeNull();
  });

  it("throws INTERNAL_ERROR on a transport failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("network down")),
    );
    const err = await catchApiError(apiRequest("/x", { method: "GET" }));
    expect(err.code).toBe("INTERNAL_ERROR");
    expect(err.status).toBeNull();
  });

  it("runs refresh-and-retry-once on 401 INVALID_TOKEN then succeeds", async () => {
    const { setRefreshHandler } = await import("@/lib/api/client");
    const refresh = vi.fn().mockResolvedValue(undefined);
    setRefreshHandler(refresh);
    const fetchMock = vi
      .fn()
      // first call: 401 INVALID_TOKEN
      .mockResolvedValueOnce(
        jsonResponse(
          { success: false, error: { code: "INVALID_TOKEN", message: "expired" }, meta: { requestId: "r" } },
          { status: 401 },
        ),
      )
      // retry after refresh: success
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ok: true }, meta: { requestId: "r" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const data = await apiRequest<{ ok: boolean }>("/shipments", { method: "GET" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(data).toEqual({ ok: true });
    setRefreshHandler(null);
  });

  it("does not retry a second time if the refresh still yields 401", async () => {
    const { setRefreshHandler } = await import("@/lib/api/client");
    const refresh = vi.fn().mockResolvedValue(undefined);
    setRefreshHandler(refresh);
    const make401 = () =>
      jsonResponse(
        { success: false, error: { code: "INVALID_TOKEN", message: "expired" }, meta: { requestId: "r" } },
        { status: 401 },
      );
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(make401()));
    vi.stubGlobal("fetch", fetchMock);

    const err = await catchApiError(apiRequest("/shipments", { method: "GET" }));
    expect(err.code).toBe("INVALID_TOKEN");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    setRefreshHandler(null);
  });
});

describe("apiRequestBlob", () => {
  beforeEach(() => clearSession());

  it("returns the raw Blob on success", async () => {
    const blob = new Blob(["png-bytes"], { type: "image/png" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(blob, { status: 200 })),
    );
    const result = await apiRequestBlob("/shipments/s1/qr");
    expect(result).toBeInstanceOf(Blob);
  });

  it("throws a typed ApiError on a non-2xx response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          { success: false, error: { code: "RESOURCE_NOT_FOUND", message: "nope" }, meta: { requestId: "r" } },
          { status: 404 },
        ),
      ),
    );
    const err = await catchApiError(apiRequestBlob("/shipments/x/qr"));
    expect(err.code).toBe("RESOURCE_NOT_FOUND");
  });
});
