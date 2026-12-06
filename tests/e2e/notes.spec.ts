import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

const rows = ".notes-items .note-row";
const activeRow = '.note-row[data-active="true"]';

test("the trash asks once, then removes a note", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await expect(page.locator(rows)).toHaveCount(2);

  const other = page.locator('.note-row[data-active="false"]').first();
  const title = (await other.locator(".note-item-title").textContent())?.trim() ?? "";
  await other.locator(".note-delete").click();

  await expect(other.locator(".note-delete")).toHaveAttribute("data-armed", "true");
  await expect(page.locator(".toast-message").filter({ hasText: "Click again to delete" })).toBeVisible();
  await expect(page.locator(rows)).toHaveCount(2);

  // The button disappears with the row: fire the confirmation directly so the
  // assertion is about the delete, not about waiting on a detached target.
  await other.locator(".note-delete").dispatchEvent("click");
  await expect(page.locator(rows)).toHaveCount(1);
  await expect(page.locator(".notes-items")).not.toContainText(title);
  await expect(page.locator(".notes-textarea")).toHaveValue(/Welcome to AETHER/);
  assertNoErrors();
});

test("Delete on a focused row removes it and opens the next note", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const active = page.locator(`${activeRow} .note-item`);
  await active.focus();
  await page.keyboard.press("Delete");
  await expect(page.locator(`${activeRow} .note-delete`)).toHaveAttribute("data-armed", "true");
  await expect(page.locator(rows)).toHaveCount(2);

  await page.keyboard.press("Delete");
  await expect(page.locator(rows)).toHaveCount(1);
  await expect(page.locator(".notes-textarea")).toHaveValue(/# Field notes/);
  assertNoErrors();
});

test("switching notes disarms a pending delete", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const other = page.locator('.note-row[data-active="false"]').first();
  await other.locator(".note-delete").click();
  await expect(other.locator(".note-delete")).toHaveAttribute("data-armed", "true");

  await page.locator(`${activeRow} .note-item`).click();
  await expect(page.locator('.note-delete[data-armed="true"]')).toHaveCount(0);

  await other.locator(".note-delete").click();
  await expect(page.locator(rows)).toHaveCount(2);
  await expect(other.locator(".note-delete")).toHaveAttribute("data-armed", "true");
  assertNoErrors();
});

test("deleting the last note leaves a clean empty state", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  for (let remaining = 2; remaining > 0; remaining -= 1) {
    await page.locator(rows).first().locator(".note-item").focus();
    await page.keyboard.press("Delete");
    await expect(page.locator('.note-delete[data-armed="true"]')).toHaveCount(1);
    await page.keyboard.press("Delete");
    await expect(page.locator(rows)).toHaveCount(remaining - 1);
  }

  await expect(page.locator(".notes-empty")).toContainText("No notes yet");
  await expect(page.locator(".notes-textarea")).toHaveValue("");
  assertNoErrors();
});

test("the preview cannot execute markup from a note", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await expect(page.locator(".notes-textarea")).toBeVisible();

  const attack = [
    "# Safe",
    "",
    "<script>window.__aetherXss = 1</script>",
    '<img src=x onerror="window.__aetherXss = 2">',
    '<a href="javascript:window.__aetherXss = 3">click</a>',
  ].join("\n");

  const textarea = page.locator(".notes-textarea");
  await textarea.fill(attack);
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".notes-preview")).toBeVisible();

  const preview = page.locator(".notes-preview");
  await expect(preview).toContainText("Safe");
  await expect(preview.locator("script")).toHaveCount(0);
  await expect(preview.locator("img")).toHaveCount(0);
  await expect(preview.locator('a[href^="javascript"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __aetherXss?: number }).__aetherXss)).toBeUndefined();
  assertNoErrors();
});
