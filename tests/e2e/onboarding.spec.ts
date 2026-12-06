import { expect, test } from "@playwright/test";
import { errorGuard } from "./helpers";

/**
 * The first minute: two ways in, no tour. The dialog exists to get the
 * operator's own data on screen — or the sample that explains itself.
 */
test("a fresh profile gets two ways in, and the sample teaches", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.aether?.shell));

  const dialog = page.locator(".first-run-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".first-run-title")).toHaveText(/Where do we start/);
  await expect(dialog.locator('[data-role="first-run-mount"]')).toContainText("Open a folder");
  await expect(dialog.locator('[data-role="first-run-sample"]')).toContainText("sample workspace");

  // The mount option explains the read-only default before it does anything.
  await expect(dialog.locator('[data-role="first-run-mount"]')).toContainText("read-only");

  await dialog.locator('[data-role="first-run-sample"]').click();
  await expect(dialog).toHaveCount(0);
  const note = page.locator(".notes-textarea");
  await expect(note).toHaveValue(/Welcome to AETHER/);
  // The note teaches by naming the four gestures.
  await expect(note).toHaveValue(/tag:oggi state:open/);
  await expect(note).toHaveValue(/whatif/);
  assertNoErrors();
});

test("the chooser does not come back", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.aether?.shell));
  await page.keyboard.press("Escape");
  await expect(page.locator(".first-run-dialog")).toHaveCount(0);

  await page.reload();
  await page.waitForFunction(() => Boolean(window.aether?.shell));
  await expect(page.locator(".first-run-dialog")).toHaveCount(0);
});
