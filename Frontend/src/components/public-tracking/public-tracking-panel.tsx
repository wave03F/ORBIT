"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiOrigin } from "@/lib/config/runtime";
import type { PublicTrackingView } from "@/lib/public-tracking/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OrbitProgress } from "@/components/public-tracking/orbit-progress";
import { CopyButton } from "@/components/feedback/copy-button";
import {
  stepIndexForStatus,
  specialStateForStatus,
  statusHeadline,
  formatFriendlyDate,
} from "@/lib/public-tracking/progress";
import { Package, MapPin, Clock, CheckCircle2, AlertTriangle } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/components/providers/i18n-provider";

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
  const t = useT();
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
      <div className="space-y-1">
        <p className="text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          {t("track.goodThings")}
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
          {t("common.trackShipment")}
        </h1>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = lookup.trim();
          if (next) router.push(`/track/${encodeURIComponent(next)}`);
        }}
        className="flex items-end gap-2"
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="lookup">{t("common.trackingNumber")}</Label>
          <Input
            id="lookup"
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
            placeholder="ORB-XXXXXXXXXXXX"
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-10 items-center justify-center rounded-full bg-brand px-7 text-sm font-medium text-indigo-950 transition-colors hover:bg-brand-hover"
        >
          {t("common.track")}
        </button>
      </form>

      {view ? <TrackingDetails view={view} /> : <NotFound />}
    </div>
  );
}

function NotFound() {
  const t = useT();
  return (
    <div className="rounded-lg border p-6 text-center">
      <p className="text-muted-foreground">{t("track.notFound")}</p>
    </div>
  );
}

function TrackingDetails({ view }: { view: PublicTrackingView }) {
  const t = useT();
  const special = specialStateForStatus(view.status);
  const inStepFlow = stepIndexForStatus(view.status) >= 0;
  const delivered = view.status === "DELIVERED";
  const shareUrl =
    typeof window !== "undefined"
      ? window.location.href
      : `/track/${view.trackingNumber}`;

  return (
    <div className="space-y-6">
      {/* Status banner */}
      <div
        className={cnBanner(special, delivered)}
      >
        <div className="flex items-center gap-3">
          {special ? (
            <AlertTriangle className="size-6 shrink-0" aria-hidden />
          ) : delivered ? (
            <CheckCircle2 className="size-6 shrink-0" aria-hidden />
          ) : (
            <Package className="size-6 shrink-0" aria-hidden />
          )}
          <div>
            <p className="text-xs uppercase tracking-wider opacity-70">
              {view.trackingNumber}
            </p>
            <p className="text-lg font-semibold">
              {statusHeadline(view.status)}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <CopyButton
            value={view.trackingNumber}
            label={t("track.copyNumber")}
            copiedLabel={t("copy.copied")}
            toastMessage="Tracking number copied."
            className="border-white/40 text-white hover:bg-white/10"
          />
          <CopyButton
            value={shareUrl}
            label={t("track.copyLink")}
            copiedLabel={t("copy.linkCopied")}
            toastMessage="Tracking link copied."
            className="border-white/40 text-white hover:bg-white/10"
          />
        </div>
        {!special && !delivered && view.estimatedDeliveryAt ? (
          <p className="mt-2 text-sm opacity-80">
            {t("track.estDelivery")} · {formatFriendlyDate(view.estimatedDeliveryAt)}
          </p>
        ) : null}
        {delivered && view.deliveredAt ? (
          <p className="mt-2 text-sm opacity-80">
            {t("track.delivered")} · {formatFriendlyDate(view.deliveredAt)}
          </p>
        ) : null}
      </div>

      {/* Orbit progress */}
      {inStepFlow ? (
        <div className="rounded-xl border bg-white/60 p-5 ring-1 ring-foreground/10 dark:bg-slate-900/40">
          <OrbitProgress
            status={view.status}
            originLabel={view.origin.city}
            destinationLabel={view.destination.city}
          />
        </div>
      ) : null}

      {/* Route summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border bg-white/60 p-4 ring-1 ring-foreground/10 dark:bg-slate-900/40">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5" aria-hidden /> {t("track.from")}
          </p>
          <p className="mt-0.5 font-medium">
            {view.origin.city}, {view.origin.countryCode}
          </p>
        </div>
        <div className="rounded-xl border bg-white/60 p-4 ring-1 ring-foreground/10 dark:bg-slate-900/40">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5" aria-hidden /> {t("track.to")}
          </p>
          <p className="mt-0.5 font-medium">
            {view.destination.city}, {view.destination.countryCode}
          </p>
        </div>
      </div>

      {/* Timeline */}
      <div className="rounded-xl border bg-white/60 p-5 ring-1 ring-foreground/10 dark:bg-slate-900/40">
        <h2 className="mb-4 flex items-center gap-1.5 text-sm font-medium">
          <Clock className="size-4" aria-hidden /> {t("track.timeline")}
        </h2>
        {view.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("track.noUpdates")}</p>
        ) : (
          <ol className="relative space-y-5 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200 dark:before:bg-slate-700">
            {view.events
              .slice()
              .reverse()
              .map((e, i) => (
                <li key={i} className="relative flex gap-4">
                  <span
                    aria-hidden
                    className={cn(
                      "relative z-10 mt-0.5 size-3.5 shrink-0 rounded-full border-2",
                      i === 0
                        ? "border-brand bg-brand"
                        : "border-indigo-400 bg-white dark:bg-slate-900",
                    )}
                  />
                  <div className="flex flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-0.5">
                    <div>
                      <p
                        className={cn(
                          "text-sm font-medium",
                          i === 0
                            ? "text-indigo-950 dark:text-slate-50"
                            : "text-foreground",
                        )}
                      >
                        {e.toStatus ? statusHeadline(e.toStatus) : e.description}
                      </p>
                      {e.locationText ? (
                        <p className="text-xs text-muted-foreground">
                          {e.locationText}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {e.description}
                        </p>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatFriendlyDate(e.occurredAt)}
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

function cnBanner(special: string | null, delivered: boolean): string {
  const base = "rounded-2xl p-5 text-white shadow-sm";
  if (special) return `${base} bg-gradient-to-br from-rose-500 to-rose-700`;
  if (delivered) return `${base} bg-gradient-to-br from-emerald-500 to-emerald-700`;
  return `${base} bg-gradient-to-br from-indigo-500 to-indigo-800`;
}
