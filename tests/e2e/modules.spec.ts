import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, runIntent } from "./helpers";

const MODULES = [
  { index: 1, app: "notes", root: ".notes-app" },
  { index: 2, app: "files", root: ".files-app" },
  { index: 3, app: "monitor", root: ".monitor-app" },
  { index: 4, app: "terminal", root: ".terminal-app" },
  { index: 5, app: "settings", root: ".settings-app" },
  { index: 6, app: "lab", root: ".lab-app" },
] as const;

test("every module opens, keeps one active layer and closes cleanly", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  for (const module of MODULES) {
    await openModule(page, module.index, module.app);
    await expect(page.locator(module.root)).toBeVisible();
    await expect(page.locator(".stage-layer[data-state='active']")).toHaveCount(1);
    await expect(page.locator(".stage-layer[data-app='" + module.app + "']")).toHaveAttribute(
      "data-state",
      "active",
    );
  }

  const layersBefore = await page.locator(".stage-layer").count();
  await page.keyboard.press("Control+w");
  await expect(page.locator(".stage-layer")).toHaveCount(layersBefore - 1);
  assertNoErrors();
});

test("the terminal runs real commands against the VFS", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await openModule(page, 4, "terminal");
  const input = page.locator(".terminal-input");
  await input.fill("pwd");
  await input.press("Enter");
  await expect(page.locator(".terminal-output")).toContainText("pwd");

  await input.fill("ls /notes");
  await input.press("Enter");
  await expect(page.locator(".terminal-output")).toContainText("Welcome.md");
  assertNoErrors();
});

test("commands are namespaced to their module and disappear on close", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "open lab");
  await expect(page.locator(".lab-app")).toBeVisible();

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("lab append e2e-command");
  await expect(page.locator(".intent-result").first()).toContainText("append");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lab-log-text").first()).toContainText("e2e-command");

  await page.keyboard.press("Control+w");
  await expect(page.locator(".lab-app")).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("lab append should-not-exist");
  const titles = page.locator(".intent-result-title");
  await expect(titles.filter({ hasText: "append" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  assertNoErrors();
});
