import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, runIntent, selectTail } from "./helpers";

test("intent modes reconfigure the shell", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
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
  await gotoApp(page);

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
  await gotoApp(page);
  await selectTail(page, 10);

  await page.locator(".halo-action").filter({ hasText: "Save to VFS" }).click();
  await page.waitForTimeout(300);
  await expect(page.locator(".toast-message").last()).toContainText("saved to /notes/");
  await expect(page.locator(".notes-path")).toContainText("/notes/");
  assertNoErrors();
});

test("the halo is navigable with the keyboard and runs the active action", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator('.tree-item[data-path="/notes"]').click();
  await page.locator('.tree-item[data-path="/notes/Welcome.md"]').click({ button: "right" });

  const halo = page.locator(".halo");
  await expect(halo).toBeVisible();
  const first = page.locator('.halo-action[data-action="open-notes"]');
  await expect(first).toHaveAttribute("data-active", "true");
  await expect(first).toHaveAttribute("tabindex", "0");

  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.halo-action[data-action="copy-path"]')).toHaveAttribute(
    "data-active",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  const rename = page.locator('.halo-action[data-action="rename"]');
  await expect(rename).toHaveAttribute("data-active", "true");
  await expect(rename).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.locator(".tree-rename")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".tree-rename")).toHaveCount(0);
  await expect(halo).toBeHidden();
  assertNoErrors();
});

test("the halo does not steal arrows from a focused text field", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await selectTail(page, 8);
  await expect(page.locator(".halo")).toBeVisible();

  const active = page.locator('.halo-action[data-action="copy"]');
  await expect(active).toHaveAttribute("data-active", "true");
  await page.keyboard.press("ArrowRight");
  await expect(active).toHaveAttribute("data-active", "true");
  await expect(page.locator(".notes-textarea")).toBeFocused();
  assertNoErrors();
});
