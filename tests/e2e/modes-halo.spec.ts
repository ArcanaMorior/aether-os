import { expect, test } from "@playwright/test";
import { errorGuard, runIntent, selectTail } from "./helpers";

test("intent modes reconfigure the shell", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "command");

  await page.keyboard.press("Alt+m");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "canvas");
  await expect(page.locator(".inspector")).toBeHidden();

  await runIntent(page, "mode deep");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "deep");
  await expect(page.locator(".inspector")).toBeHidden();
  await expect(page.locator(".stage")).toBeVisible();

  await runIntent(page, "mode command");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "command");
  await expect(page.locator(".inspector")).toBeVisible();
  assertNoErrors();
});

test("selection halo appears at the caret and analyzes text", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");

  await selectTail(page, 12);
  const halo = page.locator(".halo");
  await expect(halo).toBeVisible();
  await expect(page.locator(".halo-preview")).not.toBeEmpty();

  const preview = await page.locator(".halo-preview").textContent();
  expect(preview?.trim().length ?? 0).toBeGreaterThan(0);

  await page.locator(".halo-action").filter({ hasText: "Analyze" }).click();
  await expect(page.locator(".toast-message").last()).toContainText("Analyze");
  await expect(page.locator(".toast-message").last()).toContainText("words");
  assertNoErrors();
});

test("the halo can save a selection to the VFS", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");
  await selectTail(page, 10);

  await page.locator(".halo-action").filter({ hasText: "Save to VFS" }).click();
  await page.waitForTimeout(300);
  await expect(page.locator(".toast-message").last()).toContainText("saved to /notes/");
  await expect(page.locator(".notes-path")).toContainText("/notes/");
  assertNoErrors();
});
