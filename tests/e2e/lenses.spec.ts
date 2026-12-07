import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * A lens is a query pinned to the stage: it must show up without opening a
 * module, and refresh when the workspace changes.
 */
test("a pinned query stays in view and follows the workspace", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const dock = page.locator('[data-role="instruments"]');
  // The sample workspace ships with one live lens (the `#watch` line at the end
  // of the Welcome note). `mine` is the one this spec pins, and it is identified
  // by its own query so the seeded one never confuses the assertions.
  const mine = dock.locator(".inst-block").filter({ hasText: "tag:lente" });

  await expect(dock).toBeVisible();

  await runIntent(page, "lens tag:lente state:open");
  await expect(page.locator(".toast-message").filter({ hasText: "Lens pinned" })).toBeVisible();

  await expect(mine).toHaveCount(1);
  await expect(mine.locator(".inst-query")).toHaveText("tag:lente state:open");
  await expect(mine.locator(".inst-surface")).toContainText("Nothing matches");

  // A change elsewhere shows up in the lens, with no module opened for it.
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Lente.md", "- [ ] comprare il pane #lente\n", { createParents: true });
  });
  await expect(mine.locator(".inst-surface")).toContainText("/notes/Lente.md", { timeout: 6_000 });
  await expect(page.locator('.stage-layer[data-app="digest"]')).toHaveCount(0);

  // The lens is workspace data: it survives a reload.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.aether?.shell));
  await expect(dock).toBeVisible();
  await expect(mine.locator(".inst-query")).toHaveText("tag:lente state:open");

  // Removing it removes it — and when the dock has nothing left pinned, it goes.
  await mine.locator(".inst-remove").click();
  await expect(mine).toHaveCount(0);
  const others = dock.locator(".inst-block");
  while ((await others.count()) > 0) await others.first().locator(".inst-remove").click();
  await expect(dock).toBeHidden();
  assertNoErrors();
});
