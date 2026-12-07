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
  const mine = dock.locator(".inst-block").filter({ hasText: "tag:lente" });

  // The sample workspace ships with a lens that a `#watch` directive owns, and the
  // watcher recreates it whenever the note is saved. Remove the *directive* first,
  // not the lens: otherwise this spec races the feature it is sharing a page with.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) return;
    const text = kernel.fs.read("/notes/Welcome.md");
    kernel.fs.write(
      "/notes/Welcome.md",
      text
        .split("\n")
        .filter((line) => !line.includes("#watch"))
        .join("\n"),
    );
  });
  await expect(dock).toBeHidden({ timeout: 8_000 });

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

  // And removing the last lens removes the dock with it.
  await mine.locator(".inst-remove").click();
  await expect(mine).toHaveCount(0);
  await expect(dock).toBeHidden();
  assertNoErrors();
});
