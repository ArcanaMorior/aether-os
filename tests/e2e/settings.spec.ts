import { expect, test } from "@playwright/test";
import { appendToNote, errorGuard, gotoApp, runIntent } from "./helpers";

test("export, modify and import a workspace back", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const kept = `E2E-KEEP-${Date.now()}`;
  await appendToNote(page, kept);
  const backup = await page.evaluate(() =>
    (window as unknown as { aether: { kernel: { exportWorkspace(): string } } }).aether.kernel.exportWorkspace(),
  );

  const discarded = `E2E-DISCARD-${Date.now()}`;
  await appendToNote(page, discarded);

  await runIntent(page, "open settings");
  await expect(page.locator(".settings-app")).toBeVisible();
  await page.locator(".settings-file-input").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup, "utf8"),
  });

  const importBtn = page.locator(".settings-actions").first().locator(".btn").nth(1);
  await expect(importBtn).toContainText("Replace with backup.json");
  await expect(page.locator(".settings-import-status")).toContainText("Click again");
  await importBtn.click();

  await expect(page.locator(".notes-app")).toBeVisible();
  const text = await page.locator(".notes-textarea").inputValue();
  expect(text).toContain(kept);
  expect(text).not.toContain(discarded);
  assertNoErrors();
});

test("a malformed import is refused and keeps the workspace", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const marker = `E2E-SAFE-${Date.now()}`;
  await appendToNote(page, marker);
  await runIntent(page, "open settings");

  await page.locator(".settings-file-input").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":2}', "utf8"),
  });
  const importBtn = page.locator(".settings-actions").first().locator(".btn").nth(1);
  await importBtn.click();

  await expect(page.locator(".settings-app")).toBeVisible();
  await expect(page.locator(".settings-import-status")).toContainText(
    "Unsupported workspace version",
  );
  await page.keyboard.press("Alt+1");
  await expect(page.locator(".notes-textarea")).toHaveValue(new RegExp(marker));
  assertNoErrors();
});

test("reset needs a second confirmation", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await appendToNote(page, `E2E-RESET-${Date.now()}`);
  await runIntent(page, "open settings");

  const reset = page.locator(".settings-danger .settings-actions .btn").last();
  await reset.click();
  await expect(reset).toContainText("Confirm reset");
  await expect(page.locator(".settings-app")).toBeVisible();

  await reset.click();
  await expect(page.locator(".notes-app")).toBeVisible();
  await expect(page.locator(".notes-textarea")).not.toHaveValue(/E2E-RESET-/);
  assertNoErrors();
});

test("theme packs preview on hover and commit on click", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  await page.locator(".theme-pack-button").filter({ hasText: "Contrast" }).hover();
  await expect(page.locator("html")).toHaveAttribute("data-pack", "contrast");
  await page.mouse.move(10, 10);
  await expect(page.locator("html")).toHaveAttribute("data-pack", "aether");

  await page.locator(".theme-pack-button").filter({ hasText: "Paper" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-pack", "paper");
  await page.locator(".theme-pack-button").filter({ hasText: "Blueprint" }).hover();
  await expect(page.locator("html")).toHaveAttribute("data-pack", "blueprint");
  await page.mouse.move(10, 10);
  await expect(page.locator("html")).toHaveAttribute("data-pack", "paper");
  assertNoErrors();
});
