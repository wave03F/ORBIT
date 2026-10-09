"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { shipmentKeys } from "@/lib/api/query-keys";
import { isApiError } from "@/lib/errors/api-error";
import { useGeolocation, type GeolocationReading } from "@/hooks/use-geolocation";
import { Button } from "@/components/ui/button";

/**
 * Live location sharing for the active courier (Requirement 7.9–7.15).
 * Posts each reading to `POST /shipments/{id}/location` and handles:
 *   - 409 STALE_LOCATION  → discard silently
 *   - 429 RATE_LIMITED    → back off for the Retry-After window
 *   - 422 INVALID_TRANSITION → stop sharing + refetch the detail
 */
export function LocationSharingControl({ shipmentId }: { shipmentId: string }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<string | null>(null);
  const backoffUntilRef = useRef<number>(0);
  const stopRef = useRef<() => void>(() => {});

  const send = useCallback(
    async (reading: GeolocationReading) => {
      if (Date.now() < backoffUntilRef.current) return; // 429 backoff
      try {
        await apiRequest(`/shipments/${shipmentId}/location`, {
          method: "POST",
          body: reading,
        });
        setStatus("Sharing your live location.");
      } catch (error) {
        if (!isApiError(error)) return;
        if (error.code === "STALE_LOCATION") {
          // Outdated reading — discard silently.
          return;
        }
        if (error.code === "RATE_LIMITED") {
          const secs = error.retryAfterSeconds ?? 5;
          backoffUntilRef.current = Date.now() + secs * 1000;
          setStatus(`Rate limited — backing off for ${secs}s.`);
          return;
        }
        if (
          error.code === "INVALID_TRANSITION" ||
          error.code === "FORBIDDEN" ||
          error.code === "RESOURCE_NOT_FOUND"
        ) {
          stopRef.current();
          queryClient.invalidateQueries({
            queryKey: shipmentKeys.detail(shipmentId),
          });
          setStatus("Location sharing stopped — this delivery is no longer active.");
          return;
        }
        setStatus("Couldn't send your location.");
      }
    },
    [shipmentId, queryClient],
  );

  const { sharing, error, start, stop } = useGeolocation(send);
  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  return (
    <div className="space-y-2 rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Live location</p>
          <p className="text-sm text-muted-foreground">
            Share your location with the customer while delivering.
          </p>
        </div>
        <Button
          variant={sharing ? "destructive" : "default"}
          onClick={() => {
            setStatus(null);
            if (sharing) stop();
            else start();
          }}
        >
          {sharing ? "Stop sharing" : "Share location"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {status ? (
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}
