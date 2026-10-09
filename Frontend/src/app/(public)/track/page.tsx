import type { Metadata } from "next";
import { TrackLookup } from "@/components/public-tracking/track-lookup";
import { OrbitBackground } from "@/components/brand/orbit-background";
import { OrbitLogo } from "@/components/brand/orbit-logo";

export const metadata: Metadata = {
  title: "Track your shipment — Orbit Delivery",
  description: "Enter a tracking number to see your shipment status in real time.",
};

/**
 * Public tracking landing (design.md §14). The `/track` entry point reached
 * from the marketing hero: a tracking-number lookup form that navigates to
 * `/track/[trackingNumber]`. No auth, no socket.
 */
export default function TrackIndexPage() {
  return (
    <OrbitBackground className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center px-6">
        <OrbitLogo size="sm" />
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-2xl">
          <TrackLookup />
        </div>
      </main>
    </OrbitBackground>
  );
}
