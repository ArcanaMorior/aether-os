import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * A lens is a query pinned to the stage: it must show up without opening a
 * module, and refresh when the workspace changes.
 */
test("a pinned query stays in view and follows the workspace", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "lens tag:lente state:open");
  await expect(page.locator(".toast-message").filter({ hasText: "Lens pinned" })).toBeVisible();

  const dock = page.locator('[data-role="instruments"]');
  await expect(dock).toBeVisible();
  await expect(dock.locator(".inst-query")).toHaveText("tag:lente state:open");
  await expect(dock.locator(".inst-surface")).toContainText("Nothing matches");

  // A change elsewhere shows up in the lens, with no module opened for it.
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Lente.md", "- [ ] comprare il pane #lente\n", { createParents: true });
  });
  await expect(dock.locator(".inst-surface")).toContainText("/notes/Lente.md", { timeout: 6_000 });
  await expect(page.locator('.stage-layer[data-app="digest"]')).toHaveCount(0);

  // The lens is workspace data: it survives a reload.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.aether?.shell));
  await expect(page.locator('[data-role="instruments"]')).toBeVisible();
  await expect(page.locator('[data-role="instruments"] .inst-query')).toHaveText("tag:lente state:open");

  // And it can be removed.
  await page.locator(".inst-remove").first().click();
  await expect(page.locator('[data-role="instruments"]')).toBeHidden();
  assertNoErrors();
});
