import type { components } from "@/lib/api/generated/schema";

/**
 * The stable, machine-readable error-code union (design.md §10, Requirement
 * 17). Sourced directly from the generated OpenAPI `ErrorBody.code` enum so
 * it can never drift from the backend contract — if the backend adds or
 * renames a code, regenerating the client changes this type and the
 * `ERROR_MESSAGES` map (a `Record<StableErrorCode, …>`) fails to compile
 * until updated.
 */
export type StableErrorCode = NonNullable<
  components["schemas"]["ErrorBody"]["code"]
>;

/** All 17 known codes as a runtime array, for exhaustive iteration/testing. */
export const STABLE_ERROR_CODES = [
  "AI_UNAVAILABLE",
  "ASSIGNMENT_CONFLICT",
  "AUTHENTICATION_REQUIRED",
  "DATABASE_UNAVAILABLE",
  "DUPLICATE_RESOURCE",
  "FEATURE_DISABLED",
  "FORBIDDEN",
  "INTERNAL_ERROR",
  "INVALID_CREDENTIALS",
  "INVALID_REFRESH_TOKEN",
  "INVALID_TOKEN",
  "INVALID_TRANSITION",
  "RATE_LIMITED",
  "RESOURCE_NOT_FOUND",
  "STALE_LOCATION",
  "VALIDATION_ERROR",
  "VERSION_CONFLICT",
] as const satisfies readonly StableErrorCode[];

/** Narrow an arbitrary string to a known `StableErrorCode`. */
export function isStableErrorCode(value: string): value is StableErrorCode {
  return (STABLE_ERROR_CODES as readonly string[]).includes(value);
}
