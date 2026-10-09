import { apiBaseUrl } from "@/lib/config/runtime";
import { getAccessToken } from "@/lib/auth/session-store";
import { ApiError } from "@/lib/errors/api-error";
import { isStableErrorCode, type StableErrorCode } from "@/lib/errors/stable-error-code";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestInitLike {
  method: HttpMethod;
  body?: unknown;
  query?: Record<string, QueryValue>;
  /** Skip the Authorization header (public/no-auth routes, Requirement 2.9). */
  noAuth?: boolean;
  signal?: AbortSignal;
}

/** No-auth REST paths (relative to `/api/v1`) per Requirement 2.9. */
const NO_AUTH_PATHS = new Set<string>([
  "/auth/register",
  "/auth/login",
  "/auth/refresh",
]);

/**
 * Injected single-flight refresh handler (design.md §5.2). Set once at app
 * startup via `setRefreshHandler` to avoid a circular import between the
 * client and `lib/auth/refresh`. When unset (e.g. in isolated client unit
 * tests) a 401 simply surfaces as an ApiError without a retry.
 */
type RefreshHandler = () => Promise<unknown>;
let refreshHandler: RefreshHandler | null = null;

export function setRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(`${apiBaseUrl}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function parseRetryAfter(headers: Headers): number | null {
  const raw = headers.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? seconds : null;
}

interface ErrorEnvelopeShape {
  success: false;
  error: { code: string; message: string; details?: Record<string, unknown> | null };
  meta?: { requestId?: string };
}

interface SuccessEnvelopeShape<T> {
  success: true;
  data: T;
  meta?: { requestId?: string };
}function toApiError(payload: unknown, status: number, headers: Headers): ApiError {
  const envelope = payload as Partial<ErrorEnvelopeShape> | null;
  const rawCode = envelope?.error?.code;
  const code: StableErrorCode =
    typeof rawCode === "string" && isStableErrorCode(rawCode)
      ? rawCode
      : "INTERNAL_ERROR";
  return new ApiError({
    code,
    message: envelope?.error?.message ?? "Request failed",
    details: envelope?.error?.details ?? null,
    requestId: envelope?.meta?.requestId ?? null,
    retryAfterSeconds: parseRetryAfter(headers),
    status,
  });
}

function buildHeaders(path: string, hasBody: boolean, noAuth?: boolean): Headers {
  const headers = new Headers();
  if (hasBody) headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  const skipAuth = noAuth ?? NO_AUTH_PATHS.has(path);
  if (!skipAuth) {
    const token = getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

/**
 * Typed REST wrapper (design.md §6.2). Builds the URL with query params
 * (dropping `undefined`/`null`), attaches the bearer token unless the path
 * is a no-auth route, parses the Success/Error envelope, and throws a typed
 * `ApiError` on `success: false` or a transport failure. On `401
 * INVALID_TOKEN` it runs the single-flight refresh-and-retry-once flow
 * (design.md §5.2) via the injected refresh handler.
 */
export async function apiRequest<TResponse>(
  path: string,
  init: RequestInitLike,
  _retried = false,
): Promise<TResponse> {
  const url = buildUrl(path, init.query);
  const hasBody = init.body !== undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: buildHeaders(path, hasBody, init.noAuth),
      body: hasBody ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch {
    // Network/transport failure — surface as a generic internal error.
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "The network request could not be completed.",
      status: null,
    });
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok || (payload as { success?: boolean } | null)?.success === false) {
    const error = toApiError(payload, response.status, response.headers);
    // Single-flight refresh-and-retry-once on an expired access token.
    const skipAuth = init.noAuth ?? NO_AUTH_PATHS.has(path);
    if (
      error.code === "INVALID_TOKEN" &&
      !skipAuth &&
      !_retried &&
      refreshHandler
    ) {
      await refreshHandler();
      return apiRequest<TResponse>(path, init, true);
    }
    throw error;
  }

  const envelope = payload as SuccessEnvelopeShape<TResponse> | null;
  if (!envelope || envelope.success !== true) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "The server returned an unexpected response shape.",
      status: response.status,
    });
  }
  return envelope.data;
}

/**
 * Blob variant for the QR image endpoint (`GET /shipments/{id}/qr`,
 * Requirement 5.15). Returns the raw `Blob` instead of parsing a JSON
 * envelope; a non-2xx response is parsed as an error envelope when possible.
 */
export async function apiRequestBlob(
  path: string,
  init: Omit<RequestInitLike, "body"> = { method: "GET" },
): Promise<Blob> {
  const url = buildUrl(path, init.query);
  const headers = buildHeaders(path, false, init.noAuth);
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers,
      signal: init.signal,
    });
  } catch {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "The network request could not be completed.",
      status: null,
    });
  }

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw toApiError(payload, response.status, response.headers);
  }
  return response.blob();
}


export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface WithMeta<T> {
  data: T;
  pagination: PaginationMeta | null;
  requestId: string | null;
}

/**
 * Like `apiRequest` but returns the parsed `data` together with
 * `meta.pagination` for collection endpoints (design.md §6: pagination comes
 * from `meta.pagination`). Shares the same refresh-and-retry-once behavior.
 */
export async function apiRequestWithMeta<TResponse>(
  path: string,
  init: RequestInitLike,
  _retried = false,
): Promise<WithMeta<TResponse>> {
  const url = buildUrl(path, init.query);
  const hasBody = init.body !== undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: buildHeaders(path, hasBody, init.noAuth),
      body: hasBody ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "The network request could not be completed.",
      status: null,
    });
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok || (payload as { success?: boolean } | null)?.success === false) {
    const error = toApiError(payload, response.status, response.headers);
    const skipAuth = init.noAuth ?? NO_AUTH_PATHS.has(path);
    if (error.code === "INVALID_TOKEN" && !skipAuth && !_retried && refreshHandler) {
      await refreshHandler();
      return apiRequestWithMeta<TResponse>(path, init, true);
    }
    throw error;
  }

  const envelope = payload as
    | (SuccessEnvelopeShape<TResponse> & {
        meta?: { requestId?: string; pagination?: PaginationMeta };
      })
    | null;
  if (!envelope || envelope.success !== true) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "The server returned an unexpected response shape.",
      status: response.status,
    });
  }
  return {
    data: envelope.data,
    pagination: envelope.meta?.pagination ?? null,
    requestId: envelope.meta?.requestId ?? null,
  };
}
