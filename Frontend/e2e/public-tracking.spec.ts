import { test, expect } from "@playwright/test";

/**
 * Public tracking end-to-end (Requirement 14). Requires a running backend
 * (PLAYWRIGHT_BASE_URL / dev server proxying to the ORBIT API). The unknown
 * tracking number renders the uniform not-found message without revealing
 * existence; a valid seeded number renders the projection.
 */

test.describe("public tracking", () => {
  test("unknown tracking number shows the uniform not-found message", async ({
    page,
  }) => {
    await page.goto("/track/ORB-UNKNOWN00000");
    await expect(page.getByRole("heading", { name: /track a shipment/i })).toBeVisible();
    await expect(
      page.getByText(/couldn't find a shipment with that tracking number/i),
    ).toBeVisible();
  });

  test("the lookup form navigates to a different tracking number", async ({
    page,
  }) => {
    await page.goto("/track/ORB-UNKNOWN00000");
    await page.getByLabel(/tracking number/i).fill("ORB-ABCDEF123456");
    await page.getByRole("button", { name: /^track$/i }).click();
    await expect(page).toHaveURL(/\/track\/ORB-ABCDEF123456$/);
  });
});
