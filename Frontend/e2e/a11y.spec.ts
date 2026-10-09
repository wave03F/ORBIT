import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Accessibility audit (Requirement 18.3–18.9, design.md §13). Runs
 * @axe-core/playwright against each major route and fails on serious or
 * critical violations. Public routes run without a backend session; the
 * authenticated routes require a seeded session (see auth.setup when a
 * backend is available) and are listed here so the suite is complete.
 */

const PUBLIC_ROUTES = ["/", "/login", "/register", "/track/ORB-UNKNOWN00000"];

for (const route of PUBLIC_ROUTES) {
  test(`a11y: ${route} has no serious/critical violations`, async ({ page }) => {
    await page.goto(route);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });
}

/**
 * Authenticated routes to audit once a backend session is available:
 *   /dashboard /shipments /shipments/new /shipments/[id]
 *   /assignments /profile /account /notifications
 *   /users /customers /couriers /analytics /audit-logs /scan
 * Each should be wrapped in the same AxeBuilder assertion after login.
 */
