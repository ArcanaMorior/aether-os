import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

/**
 * The black screen. `index.html` can arrive referencing a bundle that is no longer
 * on the server: the deploy replaces the whole branch and the CDN keeps the page
 * for 60 seconds. The module never runs, the tab stays empty, and nothing on
 * screen says why — which a visitor reads as "this site does not work".
 *
 * The guardian is inlined in `index.html`, so it survives the failure it reports.
 */
test("a page whose bundle is gone says so instead of staying black", async ({ page }) => {
  const assertNoErrors = errorGuard(page, {
    ignore: [/Failed to load resource/i, /net::ERR_FAILED/i, /script failed/i],
  });

  await page.route("**/assets/index-*.js", (route) => route.abort());
  await page.goto("/");

  const panel = page.locator("#aether-boot-report");
  await expect(panel).toBeVisible({ timeout: 10_000 });
  await expect(panel).toHaveAttribute("role", "alert");
  // The message is localised by the browser, not by the app (the app never ran).
  await expect(panel.locator("h1")).toContainText(/did not start/i);
  await expect(panel.locator("button")).toContainText(/reload/i);
  await expect(panel).toContainText(/script failed/i);
  assertNoErrors();
});

test("a working page shows no guardian", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.waitForTimeout(500);
  await expect(page.locator("#aether-boot-report")).toHaveCount(0);
  assertNoErrors();
});
