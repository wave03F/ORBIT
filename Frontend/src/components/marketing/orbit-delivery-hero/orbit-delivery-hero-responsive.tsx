"use client";

import { lazy, Suspense } from "react";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { OrbitDeliveryHeroMobile } from "./orbit-delivery-hero-mobile";

/**
 * Chooses the landing hero by viewport (design: desktop and mobile are
 * separate experiences). The desktop 3D hero is lazy-loaded so phones never
 * download the Three.js/WebGL bundle. Until the breakpoint resolves on the
 * client (SSR returns null), a brand-colored placeholder holds the layout to
 * avoid a flash and a hydration mismatch.
 */
const OrbitDeliveryHeroDesktop = lazy(() =>
  import("./orbit-delivery-hero").then((m) => ({ default: m.default })),
);

function HeroPlaceholder() {
  return (
    <div className="h-screen w-screen bg-[radial-gradient(ellipse_at_6%_15%,_#fcfcfb_0%,_#f1f1ee_100%)] dark:bg-[radial-gradient(ellipse_at_6%_15%,_#10153a_0%,_#0d1130_100%)]" />
  );
}

export function OrbitDeliveryHeroResponsive() {
  const isMobile = useIsMobile();

  if (isMobile === null) return <HeroPlaceholder />;
  if (isMobile) return <OrbitDeliveryHeroMobile />;

  return (
    <Suspense fallback={<HeroPlaceholder />}>
      <OrbitDeliveryHeroDesktop />
    </Suspense>
  );
}
