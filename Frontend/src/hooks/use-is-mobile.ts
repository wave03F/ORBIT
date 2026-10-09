"use client";

import { useEffect, useState } from "react";

/**
 * SSR-safe mobile breakpoint hook. Returns `null` on the first render (server
 * and initial client) so callers can defer the desktop/mobile decision until
 * after mount — avoiding a hydration mismatch — then resolves to a boolean on
 * the client and updates live on resize/orientation change.
 *
 * The 768px cut matches the Tailwind `md` breakpoint used across the app.
 */
export function useIsMobile(maxWidthPx = 767): boolean | null {
  const [isMobile, setIsMobile] = useState<boolean | null>(null);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${maxWidthPx}px)`);
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [maxWidthPx]);

  return isMobile;
}
