import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

test("switching to Italian reloads and translates the shell", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  await page.locator(".segment").filter({ hasText: "Italiano" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "Moduli");
  await expect(page.locator(".intent-input")).toHaveAttribute(
    "placeholder",
    /apri note, tema chiaro/i,
  );
  await expect(page.locator(".session-label").first()).toHaveText("Moduli");

  // The choice survives a reload and the localised intent still works.
  await reloadApp(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await runIntent(page, "apri files");
  await expect(page.locator(".files-app")).toBeVisible();
  assertNoErrors();
});

test("the language choice is stored and can go back to English", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");
  await page.locator(".segment").filter({ hasText: "Italiano" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "it");

  await runIntent(page, "apri impostazioni");
  await expect(page.locator(".settings-app")).toBeVisible();
  await page.locator(".segment").filter({ hasText: "English" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "Modules");
  assertNoErrors();
});
