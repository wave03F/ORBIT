import type { Metadata } from "next";
import { apiOrigin } from "@/lib/config/runtime";
import type { PublicTrackingView } from "@/lib/public-tracking/types";
import { PublicTrackingPanel } from "@/components/public-tracking/public-tracking-panel";
import { OrbitBackground } from "@/components/brand/orbit-background";
import { OrbitLogo } from "@/components/brand/orbit-logo";

export const metadata: Metadata = {
  title: "Track your shipment — Orbit Delivery",
};

/** Fetch the public projection server-side (SSR, no auth). */
async function fetchTracking(
  trackingNumber: string,
): Promise<PublicTrackingView | null> {
  try {
    const res = await fetch(
      `${apiOrigin}/api/v1/public/tracking/${encodeURIComponent(trackingNumber)}`,
      { cache: "no-store", headers: { Accept: "application/json" } },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { success?: boolean; data?: PublicTrackingView };
    return body.success && body.data ? body.data : null;
  } catch {
    return null;
  }
}

/**
 * Public tracking page (design.md §6.5, Requirement 14). The one SSR route.
 * Renders exactly the PublicTrackingView fields with a uniform 404 message,
 * and hands off to a client panel for the ≤30s polling and the
 * different-tracking-number lookup. No Socket.IO connection on this page.
 */
export default async function PublicTrackingPage({
  params,
}: {
  params: Promise<{ trackingNumber: string }>;
}) {
  const { trackingNumber } = await params;
  const initial = await fetchTracking(trackingNumber);

  return (
    <OrbitBackground className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center px-6">
        <OrbitLogo size="sm" />
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 p-6">
        <PublicTrackingPanel
          key={trackingNumber}
          trackingNumber={trackingNumber}
          initial={initial}
        />
      </main>
    </OrbitBackground>
  );
}
