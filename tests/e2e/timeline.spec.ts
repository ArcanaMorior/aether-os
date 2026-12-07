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
  // The baseline is not 1: the sample workspace ships with a live lens, and the
  // boot that creates it writes a file. Count from here, not from an assumption.
  const rows = page.locator(".timeline-row");
  const baseline = await rows.count();
  expect(baseline).toBeGreaterThanOrEqual(2);
  await expect(page.locator(".timeline-row").last()).toContainText("Edited");

  await page.locator(".timeline-row").first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");

  await expect(page.locator(".notes-textarea")).not.toHaveValue(new RegExp(marker));

  const branch = `E2E-BRANCH-${Date.now()}`;
  await appendToNote(page, branch);
  await page.keyboard.press("Alt+t");
  // Two, not `baseline`: restoring the first entry discarded everything after it
  // (the lens write of the boot and the earlier edit); the new edit is the second
  // entry — seed, then this. That is the whole point of going back.
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("Edited");
  assertNoErrors();
});
