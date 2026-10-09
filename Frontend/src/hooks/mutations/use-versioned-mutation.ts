"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { shipmentKeys } from "@/lib/api/query-keys";
import { isApiError } from "@/lib/errors/api-error";

/**
 * Shared wrapper for mutations that submit a `version` (status transitions,
 * detail edits, assign/reassign) — design.md §6.4. On success it invalidates
 * the detail/list/tracking keys. On `409 VERSION_CONFLICT` it refetches the
 * detail query and surfaces the conflict (never auto-retries); the caller
 * re-opens the form against the refreshed version (Requirement 5.12).
 */
export function useVersionedMutation<TBody, TResult>(options: {
  shipmentId: string;
  method: "PATCH" | "POST";
  path: string;
  onConflict?: () => void;
}) {
  const queryClient = useQueryClient();
  return useMutation<TResult, unknown, TBody>({
    mutationFn: (body: TBody) =>
      apiRequest<TResult>(options.path, { method: options.method, body }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: shipmentKeys.detail(options.shipmentId),
      });
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      queryClient.invalidateQueries({
        queryKey: shipmentKeys.tracking(options.shipmentId),
      });
    },
    onError: (error) => {
      if (isApiError(error) && error.code === "VERSION_CONFLICT") {
        queryClient.invalidateQueries({
          queryKey: shipmentKeys.detail(options.shipmentId),
        });
        options.onConflict?.();
      }
    },
  });
}
