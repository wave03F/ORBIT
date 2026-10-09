"use client";

import { useEffect, useState } from "react";
import { apiRequestBlob } from "@/lib/api/client";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBanner } from "@/components/feedback/error-banner";

/**
 * Renders the shipment QR as an <img> backed by an object URL from
 * `apiRequestBlob` (design.md §6.2, Requirement 5.15). The object URL is
 * revoked on unmount / id change to avoid leaks.
 */
export function QrImage({ shipmentId }: { shipmentId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    apiRequestBlob(`/shipments/${shipmentId}/qr`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => {
        if (!cancelled) setError(e);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [shipmentId]);

  if (error) return <ErrorBanner error={error} title="Couldn't load the QR code" />;
  if (!url) return <Skeleton className="size-48" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="Shipment QR code"
      width={192}
      height={192}
      className="size-48 rounded-lg border bg-white p-2"
    />
  );
}
