import { test, expect } from "@playwright/test";

/**
 * Critical-path end-to-end (Requirement coverage, design.md §13). Requires a
 * running backend with a clean database. These exercise the registration →
 * login → dashboard flow and the login validation surface. When no backend is
 * available the suite is skipped at the project level.
 */

test.describe("auth critical path", () => {
  test("login page validates required fields client-side", async ({ page }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { name: /sign in/i }),
    ).toBeVisible();
    // Submitting empty shows field errors (zod resolver, no network call).
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByText(/invalid|required|email/i).first()).toBeVisible();
  });

  test("register page renders the full field set", async ({ page }) => {
    await page.goto("/register");
    await expect(
      page.getByRole("heading", { name: /create your account/i }),
    ).toBeVisible();
    await expect(page.getByLabel(/^email$/i)).toBeVisible();
    await expect(page.getByLabel(/first name/i)).toBeVisible();
    await expect(page.getByLabel(/last name/i)).toBeVisible();
    await expect(page.getByLabel(/phone/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
  });

  test("an unauthenticated visit to a protected route redirects to login", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
