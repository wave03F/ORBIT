import type { Metadata } from "next";
import { OrbitDeliveryHeroResponsive } from "@/components/marketing/orbit-delivery-hero";

export const metadata: Metadata = {
  title: "Orbit Delivery",
  description:
    "Track every shipment in real time, from pickup to your door. Orbit Delivery connects customers, couriers, and dispatch on one platform.",
};

/**
 * Public landing page, per design.md's (public) route group. The hero is
 * split into separate desktop (3D WebGL) and mobile (lightweight) experiences
 * chosen at runtime by viewport — see OrbitDeliveryHeroResponsive.
 */
export default function HomePage() {
  return <OrbitDeliveryHeroResponsive />;
}
