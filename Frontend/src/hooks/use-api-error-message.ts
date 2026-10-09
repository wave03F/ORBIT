"use client";

import { useMemo } from "react";
import { isApiError } from "@/lib/errors/api-error";
import { resolveErrorMessage } from "@/lib/errors/error-messages";

/**
 * Resolve a user-facing message from any thrown value through the single
 * `ERROR_MESSAGES` mapping (design.md §10, Requirement 17). An `ApiError`
 * resolves by its stable code (passing `retryAfterSeconds` for the
 * `RATE_LIMITED` countdown); any other value falls back to the generic
 * `INTERNAL_ERROR` message. The `requestId` is returned alongside so a
 * persistent-error UI can surface it per Requirement 17.6.
 */
export function useApiErrorMessage(error: unknown): {
  message: string;
  requestId: string | null;
  retryAfterSeconds: number | null;
} {
  return useMemo(() => {
    if (isApiError(error)) {
      return {
        message: resolveErrorMessage(error.code, {
          retryAfterSeconds: error.retryAfterSeconds,
        }),
        requestId: error.requestId,
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    return {
      message: resolveErrorMessage("INTERNAL_ERROR"),
      requestId: null,
      retryAfterSeconds: null,
    };
  }, [error]);
}
