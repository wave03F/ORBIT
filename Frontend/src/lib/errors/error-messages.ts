import type { StableErrorCode } from "./stable-error-code";

/**
 * Context passed to a message factory. Only `RATE_LIMITED` currently reads
 * it (`retryAfterSeconds`), but every entry takes the same optional argument
 * so the map stays a uniform `Record`.
 */
export interface ErrorMessageContext {
  retryAfterSeconds?: number | null;
}

/**
 * The single error-code-to-message mapping (design.md §10, Requirement 17).
 * Consumed everywhere via `useApiErrorMessage`; never duplicated per screen.
 * Being a `Record<StableErrorCode, …>` makes it exhaustive at compile time —
 * adding a backend code without a message here is a type error.
 */
export const ERROR_MESSAGES: Record<
  StableErrorCode,
  (ctx?: ErrorMessageContext) => string
> = {
  VALIDATION_ERROR: () => "Some fields need correction.",
  AUTHENTICATION_REQUIRED: () => "Please sign in to continue.",
  INVALID_CREDENTIALS: () => "Email or password is incorrect.",
  INVALID_TOKEN: () => "Your session needs to be refreshed.",
  INVALID_REFRESH_TOKEN: () =>
    "Your session has expired. Please sign in again.",
  FORBIDDEN: () => "You don't have permission to do this.",
  RESOURCE_NOT_FOUND: () => "This item could not be found.",
  FEATURE_DISABLED: () => "This feature is currently unavailable.",
  DUPLICATE_RESOURCE: () => "This already exists.",
  INVALID_TRANSITION: () =>
    "This action is no longer available for this shipment.",
  VERSION_CONFLICT: () => "This item changed since it was loaded. Refreshing…",
  ASSIGNMENT_CONFLICT: () =>
    "This assignment conflicts with the current state.",
  STALE_LOCATION: () => "That location update was outdated and was skipped.",
  RATE_LIMITED: (ctx) =>
    `Too many attempts. Try again in ${
      ctx?.retryAfterSeconds != null
        ? `${ctx.retryAfterSeconds} seconds`
        : "a moment"
    }.`,
  DATABASE_UNAVAILABLE: () => "The service is temporarily unavailable.",
  AI_UNAVAILABLE: () => "The AI summary is temporarily unavailable.",
  INTERNAL_ERROR: () => "Something went wrong. Please try again.",
};

/**
 * Resolve a message for any code string. An unrecognized code falls back to
 * `INTERNAL_ERROR`'s message while logging the unknown code once
 * (Requirement 17.4).
 */
export function resolveErrorMessage(
  code: string,
  ctx?: ErrorMessageContext,
): string {
  const factory = (ERROR_MESSAGES as Record<string, (c?: ErrorMessageContext) => string>)[
    code
  ];
  if (factory) return factory(ctx);
  if (typeof console !== "undefined") {
    console.warn(`Unrecognized API error code: ${code}`);
  }
  return ERROR_MESSAGES.INTERNAL_ERROR(ctx);
}
