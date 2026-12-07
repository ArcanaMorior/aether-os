import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

/**
 * Lazy chunks can be gone after a deploy: a service worker may still serve the
 * previous `index.html` while the chunks it references were replaced on the
 * server. Two different failures, two different duties — and neither may end in
 * silence. Both were found by a person typing `preset` and pressing Enter.
 */
// The failure is the subject of these tests, so the console noise it produces is
// expected: `errorGuard` is here to catch *unexpected* errors.
const EXPECTED = [
  /could not open/i,   // Firefox serialises the error object as "JSHandle@object"
  /could not be loaded/i,
  /Failed to fetch dynamically imported module/i,
  // Playwright aborts the route: the browser logs the aborted request itself.
  /net::ERR_FAILED/i,
];

test("a preset content chunk that fails explains itself instead of hanging", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: EXPECTED });
  await gotoApp(page);

  for (const chunk of ["red-team", "research", "runbook", "teaching"]) {
    await page.route(`**/assets/${chunk}-*.js`, (route) => route.abort());
  }

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("preset");
  await page.keyboard.press("Enter");

  const dialog = page.locator(".presets-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".presets-failed")).toBeVisible({ timeout: 10_000 });
  await expect(dialog.locator(".presets-failed-title")).toHaveText(/could not be loaded/i);
  await expect(dialog.locator('[data-role="presets-reload"]')).toBeVisible();
  await expect(dialog.locator(".presets-loading")).toHaveCount(0);
  assertNoErrors();
});

test("a picker chunk that fails says so instead of doing nothing", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: EXPECTED });
  await gotoApp(page);

  // The dialog module itself is lazy: a `void import()` with no catch would make
  // the command look like it does not exist.
  await page.route("**/assets/presets-*.js", (route) => route.abort());

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("preset");
  await page.keyboard.press("Enter");

  await expect(page.locator(".toast-message").last()).toContainText(/could not be opened/i, {
    timeout: 10_000,
  });
  await expect(page.locator(".presets-dialog")).toHaveCount(0);
  assertNoErrors();
});
