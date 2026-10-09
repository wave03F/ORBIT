import { test, expect } from "@playwright/test";

/**
 * Phase 1 smoke test: the landing page renders. Full critical-path e2e
 * coverage is added from Phase 6 onward (design.md §13).
 */
test("landing page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Orbit Delivery/i);
});
