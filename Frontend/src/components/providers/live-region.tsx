"use client";

/**
 * Single global polite live region (design.md §12, Requirement 18.5).
 * Rendered once at the root; announcements (new notifications, realtime
 * status/assignment changes on the current page, socket connectivity
 * transitions) are pushed here in later phases. Focus is never moved into
 * this region. The imperative announcer is wired in Phase 2+ via a context;
 * Phase 1 establishes the DOM node and the `sr-only` styling.
 */
export function LiveRegion() {
  return (
    <div
      id="orbit-live-region"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    />
  );
}
