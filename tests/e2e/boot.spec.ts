import { expect, test } from "@playwright/test";
import { errorGuard } from "./helpers";

test("boots one module quickly and loads other modules lazily", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/assets/") && request.url().endsWith(".js")) {
      scripts.push(request.url());
    }
  });

  await page.goto("/");

  await expect(page.locator(".aether")).toBeVisible();
  await expect(page.locator(".notes-app")).toBeVisible();
  await expect(page.locator(".stage-layer[data-state='active']")).toHaveCount(1);
  await expect(page.locator(".stage-layer[data-app='notes']")).toHaveAttribute(
    "data-state",
    "active",
  );
  await expect(page.locator(".rail-item")).toHaveCount(6);
  await expect(page.locator("html")).toHaveAttribute("data-mode", "command");

  expect(scripts.some((url) => /\/notes-[\w-]+\.js$/.test(url))).toBe(true);
  expect(scripts.some((url) => /\/files-[\w-]+\.js$/.test(url))).toBe(false);
  expect(scripts.some((url) => /\/lab-[\w-]+\.js$/.test(url))).toBe(false);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  assertNoErrors();
});

test("restores the last module and note after a reload", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");

  const marker = `E2E-PERSIST-${Date.now()}`;
  const textarea = page.locator(".notes-textarea");
  await textarea.fill(`${await textarea.inputValue()}\n${marker}`);
  await page.waitForTimeout(900);

  await page.keyboard.press("Alt+6");
  await expect(page.locator(".lab-app")).toBeVisible();
  await page.reload();

  await expect(page.locator(".lab-app")).toBeVisible();
  await page.keyboard.press("Alt+1");
  await expect(page.locator(".notes-textarea")).toHaveValue(new RegExp(marker));
  assertNoErrors();
});
