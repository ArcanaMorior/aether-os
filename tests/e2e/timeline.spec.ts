import { expect, test } from "@playwright/test";
import { appendToNote, errorGuard, gotoApp } from "./helpers";

test("time travel restores a previous VFS state and branches from it", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const marker = `E2E-HISTORY-${Date.now()}`;
  await appendToNote(page, marker);
  await expect(page.locator(".notes-textarea")).toHaveValue(new RegExp(marker));

  await page.keyboard.press("Alt+t");
  const dialog = page.locator(".timeline-dialog");
  await expect(dialog).toBeVisible();
  await expect(page.locator(".timeline-row")).toHaveCount(2);
  await expect(page.locator(".timeline-row").last()).toContainText("Edited");

  await page.locator(".timeline-row").first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");

  await expect(page.locator(".notes-textarea")).not.toHaveValue(new RegExp(marker));

  const branch = `E2E-BRANCH-${Date.now()}`;
  await appendToNote(page, branch);
  await page.keyboard.press("Alt+t");
  await expect(page.locator(".timeline-row")).toHaveCount(2);
  await expect(page.locator(".timeline-row").last()).toContainText("Edited");
  assertNoErrors();
});
