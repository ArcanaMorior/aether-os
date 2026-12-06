import { expect, test } from "@playwright/test";
import { appendToNote, errorGuard, gotoApp, runIntent } from "./helpers";

const STATE_KEY = "aether.state.v1";

test("a full storage is reported once and the workspace keeps working", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) throw new DOMException("full", "QuotaExceededError");
      original.call(this, name, value);
    };
  }, STATE_KEY);

  await gotoApp(page);
  await appendToNote(page, `QUOTA-${Date.now()}`);
  await expect(
    page.locator(".toast-message").filter({ hasText: "Storage is full" }),
  ).toBeVisible();

  await runIntent(page, "open files");
  await expect(page.locator(".files-app")).toBeVisible();
  assertNoErrors();
});

test("state from a newer schema is left untouched and saving pauses", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  const future = JSON.stringify({
    version: 1,
    schema: 99,
    settings: { theme: "light" },
    vfs: { version: 1, rootId: "root", nodes: [] },
    session: { openApps: [], activeApp: null },
  });
  await page.addInitScript(
    ([key, payload]) => localStorage.setItem(key, payload),
    [STATE_KEY, future] as const,
  );

  await gotoApp(page);
  await runIntent(page, "open files");
  await expect(
    page.locator(".toast-message").filter({ hasText: "newer AETHER" }),
  ).toBeVisible();

  const stored = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
  expect(stored).toBe(future);
  assertNoErrors();
});
