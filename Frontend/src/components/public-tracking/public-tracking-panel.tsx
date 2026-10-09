"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiOrigin } from "@/lib/config/runtime";
import type { PublicTrackingView } from "@/lib/public-tracking/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const POLL_MS = 30_000;

/**
 * Client panel for the public tracking page (Requirement 14). Polls at the
 * ≤30s ceiling using If-None-Match (304 → keep current), renders the uniform
 * not-found message for an unknown/malformed number, and offers a
 * different-tracking-number lookup. Never opens a socket.
 */
export function PublicTrackingPanel({
  trackingNumber,
  initial,
}: {
  trackingNumber: string;
  initial: PublicTrackingView | null;
}) {
  const router = useRouter();
  const [view, setView] = useState<PublicTrackingView | null>(initial);
  const [lookup, setLookup] = useState("");
  const etagRef = useRef<string | null>(null);

  useEffect(() => {
    if (!view) return; // don't poll a not-found number
    let cancelled = false;
    const poll = async () => {
      try {
        const headers: Record<string, string> = { Accept: "application/json" };
        if (etagRef.current) headers["If-None-Match"] = etagRef.current;
        const res = await fetch(
          `${apiOrigin}/api/v1/public/tracking/${encodeURIComponent(trackingNumber)}`,
          { cache: "no-store", headers },
        );
        if (cancelled) return;
        if (res.status === 304) return; // unchanged
        const etag = res.headers.get("ETag");
        if (etag) etagRef.current = etag;
        if (res.ok) {
          const body = (await res.json()) as { data?: PublicTrackingView };
          if (body.data) setView(body.data);
        }
      } catch {
        /* transient — try again next tick */
      }
    };
    const id = setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [trackingNumber, view]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Track a shipment</h1>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = lookup.trim();
          if (next) router.push(`/track/${encodeURIComponent(next)}`);
        }}
        className="flex items-end gap-2"
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="lookup">Tracking number</Label>
          <Input
            id="lookup"
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
            placeholder="ORB-XXXXXXXXXXXX"
          />
        </div>
        <Button type="submit">Track</Button>
      </form>

      {view ? <TrackingDetails view={view} /> : <NotFound />}
    </div>
  );
}

function NotFound() {
  return (
    <div className="rounded-lg border p-6 text-center">
      <p className="text-muted-foreground">
        We couldn&apos;t find a shipment with that tracking number.
      </p>
    </div>
  );
}

function TrackingDetails({ view }: { view: PublicTrackingView }) {
  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString() : "—";
  return (
    <div className="space-y-6">
      <div className="rounded-lg border p-4">
        <p className="text-sm text-muted-foreground">{view.trackingNumber}</p>
        <p className="text-lg font-semibold">
          {view.status.replace(/_/g, " ")}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Service</dt>
          <dd>{view.serviceLevel.replace(/_/g, " ")}</dd>
          <dt className="text-muted-foreground">From</dt>
          <dd>
            {view.origin.city}, {view.origin.countryCode}
          </dd>
          <dt className="text-muted-foreground">To</dt>
          <dd>
            {view.destination.city}, {view.destination.countryCode}
          </dd>
          <dt className="text-muted-foreground">Estimated delivery</dt>
          <dd>{fmt(view.estimatedDeliveryAt)}</dd>
          <dt className="text-muted-foreground">Delivered</dt>
          <dd>{fmt(view.deliveredAt)}</dd>
          <dt className="text-muted-foreground">Last updated</dt>
          <dd>{fmt(view.lastUpdatedAt)}</dd>
        </dl>
      </div>

      <div className="rounded-lg border p-4">
        <h2 className="mb-3 text-sm font-medium">Timeline</h2>
        {view.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No public events yet.</p>
        ) : (
          <ol className="space-y-3">
            {view.events.map((e, i) => (
              <li key={i} className="flex gap-3">
                <div
                  aria-hidden
                  className="mt-1 size-2 shrink-0 rounded-full bg-primary"
                />
                <div>
                  <p className="text-sm font-medium">
                    {e.toStatus ? e.toStatus.replace(/_/g, " ") : e.type}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {e.description}
                  </p>
                  {e.locationText ? (
                    <p className="text-xs text-muted-foreground">
                      {e.locationText}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {fmt(e.occurredAt)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
