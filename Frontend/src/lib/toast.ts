"use client";

import { toast } from "sonner";
import { isApiError } from "@/lib/errors/api-error";
import { resolveErrorMessage } from "@/lib/errors/error-messages";

/**
 * Thin toast wrappers over sonner, so every screen reports success/failure
 * the same way. Errors route through the single ERROR_MESSAGES mapping so an
 * ApiError shows its stable, user-facing message (design.md §10).
 */

export function toastSuccess(message: string): void {
  toast.success(message);
}

export function toastInfo(message: string): void {
  toast(message);
}

/** Show an error toast; an ApiError resolves to its mapped message. */
export function toastError(error: unknown, fallback = "Something went wrong."): void {
  if (isApiError(error)) {
    toast.error(
      resolveErrorMessage(error.code, {
        retryAfterSeconds: error.retryAfterSeconds,
      }),
    );
    return;
  }
  toast.error(fallback);
}
