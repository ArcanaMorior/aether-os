import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

test("theme packs and light mode persist across reloads", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "open settings");
  await expect(page.locator(".settings-app")).toBeVisible();

  await page.locator(".theme-pack-button").filter({ hasText: "Paper" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-pack", "paper");
  await expect(page.locator(".theme-pack-button[data-active='true']")).toContainText("Paper");

  await runIntent(page, "theme light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await reloadApp(page);
  await expect(page.locator("html")).toHaveAttribute("data-pack", "paper");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  assertNoErrors();
});
