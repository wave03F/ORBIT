import type { StableErrorCode } from "./stable-error-code";

/**
 * The one typed error thrown by `lib/api/client.ts` whenever the backend
 * returns an `Error_Envelope` (`success: false`) or the transport fails
 * (design.md §6.2). Carries the stable code, the backend's non-disclosing
 * message, optional field-level `details`, the correlation `requestId`, and
 * — for `RATE_LIMITED` — the `Retry-After` seconds parsed from the response
 * header (the envelope body itself does not carry it).
 */
export class ApiError extends Error {
  readonly code: StableErrorCode;
  readonly details: Record<string, unknown> | null;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly status: number | null;

  constructor(args: {
    code: StableErrorCode;
    message: string;
    details?: Record<string, unknown> | null;
    requestId?: string | null;
    retryAfterSeconds?: number | null;
    status?: number | null;
  }) {
    super(args.message);
    this.name = "ApiError";
    this.code = args.code;
    this.details = args.details ?? null;
    this.requestId = args.requestId ?? null;
    this.retryAfterSeconds = args.retryAfterSeconds ?? null;
    this.status = args.status ?? null;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

/** Type guard for `ApiError` across module/realm boundaries. */
export function isApiError(value: unknown): value is ApiError {
  return (
    value instanceof ApiError ||
    (typeof value === "object" &&
      value !== null &&
      (value as { name?: unknown }).name === "ApiError" &&
      typeof (value as { code?: unknown }).code === "string")
  );
}
