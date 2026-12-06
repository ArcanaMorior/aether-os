import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * The multiverse: a backfill creates a branch with extra files; the dialog shows
 * exactly what differs, and adopting takes them into the branch you are on —
 * without deleting anything.
 */
test("two timelines are compared and one adopts from the other", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.fs.write("/notes/Uno.md", "- [ ] tetto #multiverso\n", { createParents: true });
    kernel.history.flush();
    const rule = kernel.rules.save({
      name: "Collect",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#multiverso" },
      actions: [{ kind: "append", path: "/notes/Inbox.md", template: "- {text}" }],
    });
    if (typeof rule === "string") throw new Error(rule);
  });

  // Backfill writes into a new branch, so the two timelines differ.
  const branch = await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const rule = kernel.rules.list()[0];
    if (!rule) return "";
    return kernel.history.branchesSummary().length;
  });
  expect(branch).toBe(1);

  await runIntent(page, "whatif Collect");
  const whatif = page.locator(".whatif-dialog");
  await expect(whatif).toBeVisible();
  await whatif.locator('[data-role="whatif-backfill"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "main branch is untouched" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The active branch now has the inbox; the main branch does not.
  const active = await page.evaluate(() => ({
    branches: window.aether?.kernel.history.branchesSummary().length ?? 0,
    inbox: window.aether?.kernel.fs.exists("/notes/Inbox.md") ?? false,
  }));
  expect(active.branches).toBe(2);
  expect(active.inbox).toBe(true);

  // Go back to the main branch, then compare and adopt from the backfill.
  await page.evaluate(() => {
    const history = window.aether?.kernel.history;
    const main = history?.branchesSummary().find((item) => !item.active);
    if (main) history?.switchBranch(main.id);
  });
  expect(await page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Inbox.md") ?? true)).toBe(false);

  await runIntent(page, "multiverse");
  const dialog = page.locator(".multiverse-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".multiverse-row").filter({ hasText: "/notes/Inbox.md" })).toBeVisible();
  await expect(dialog.locator('[data-role="multiverse-source"]')).toBeVisible();

  await dialog.locator(".multiverse-row").filter({ hasText: "/notes/Inbox.md" }).locator('[data-role="multiverse-adopt"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Adopted 1 file" })).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Inbox.md") ?? false))
    .toBe(true);

  // Adoption is additive: nothing was removed from the workspace.
  expect(await page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Uno.md") ?? false)).toBe(true);
  assertNoErrors();
});
