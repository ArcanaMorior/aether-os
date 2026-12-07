import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * The intent bar has had an `install` command since the first service worker, but
 * a verb you have to know is not discoverable. Settings is where a person looks.
 * The card reuses strings that were already translated, so it exists in all seven
 * languages without new copy.
 */
test("Settings offers to install it, without knowing the verb", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  const card = page.locator(".settings-card").filter({ hasText: "Install AETHER as an app" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Add it to your dock or home screen");
  await expect(card.locator("button")).toBeEnabled();
  assertNoErrors();
});

test("an already installed app says so instead of offering again", async ({ page }) => {
  const assertNoErrors = errorGuard(page);

  // `isStandalone()` is what the browser reports for a launched PWA; faking the
  // media query is how a test can be "installed" without installing anything.
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = ((query: string) =>
      query.includes("standalone") || query.includes("minimal-ui")
        ? ({ ...real("(min-width: 1px)"), matches: true, media: query } as MediaQueryList)
        : real(query)) as typeof window.matchMedia;
  });

  await gotoApp(page);
  await runIntent(page, "open settings");
  const card = page.locator(".settings-card").filter({ hasText: "AETHER is installed." });
  await expect(card).toBeVisible();
  await expect(card.locator("button")).toBeDisabled();
  assertNoErrors();
});
