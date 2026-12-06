import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

test("a run intent becomes a recent that is recalled, not re-run", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "theme light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.keyboard.press("Control+k");
  const recentGroup = page.locator(".intent-group").filter({ hasText: "Recent" });
  await expect(recentGroup).toBeVisible();
  const recent = page.locator('.intent-result[data-kind="recent"]').first();
  await expect(recent).toContainText("Switch theme");
  await expect(recent).toContainText("theme light");

  // Clicking a recent fills the bar instead of executing it again.
  await recent.click();
  await expect(page.locator(".intent-input")).toHaveValue("theme light");
  await expect(page.locator(".intent-input")).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  assertNoErrors();
});

test("recents survive a reload and can be cleared", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open files");
  await expect(page.locator(".files-app")).toBeVisible();

  await reloadApp(page);
  await page.keyboard.press("Control+k");
  await expect(page.locator('.intent-result[data-kind="recent"]')).toHaveCount(1);
  await expect(page.locator('.intent-result[data-kind="recent"]')).toContainText("Open Files");

  await page.locator(".intent-group-action").filter({ hasText: "clear" }).click();
  await expect(page.locator(".intent-group").filter({ hasText: "Recent" })).toHaveCount(0);
  await reloadApp(page);
  await page.keyboard.press("Control+k");
  await expect(page.locator('.intent-result[data-kind="recent"]')).toHaveCount(0);
  assertNoErrors();
});

test("an unmatched query explains itself and offers fallbacks", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.keyboard.press("Control+k");

  await page.locator(".intent-input").fill("zzqqxx nonsense");
  await expect(page.locator(".intent-empty")).toContainText("Nothing matches");
  const tryGroup = page.locator(".intent-group").filter({ hasText: "Try" });
  await expect(tryGroup).toBeVisible();
  await expect(page.locator('.intent-result[data-kind="result"]')).toHaveCount(3);

  await page.keyboard.press("Enter");
  await expect(page.locator(".files-app")).toBeVisible();
  assertNoErrors();
});

test("recent entries are capped and deduplicated", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  for (const query of ["open notes", "open files", "open notes"]) {
    await page.keyboard.press("Control+k");
    await page.locator(".intent-input").fill(query);
    await expect(page.locator(".intent-result").first()).toBeVisible();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
  }

  await page.keyboard.press("Control+k");
  const recents = page.locator('.intent-result[data-kind="recent"]');
  await expect(recents).toHaveCount(2);
  await expect(recents.first()).toContainText("Open Notes");
  assertNoErrors();
});
