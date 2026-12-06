import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, runIntent } from "./helpers";

/**
 * A split stage: two modules side by side, both live. The pinned one keeps
 * working while the active one takes the left side.
 */
test("two modules share the stage, and both stay interactive", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 1, "notes");

  await runIntent(page, "split files");
  const pinned = page.locator('.stage-layer[data-app="files"]');
  await expect(pinned).toHaveAttribute("data-state", "pinned");
  await expect(pinned).not.toHaveAttribute("inert", "");
  await expect(page.locator('.stage-layer[data-app="notes"]')).toHaveAttribute("data-state", "active");

  // Both are usable: the pinned tree answers a click.
  await pinned.locator('.files-tree-body [data-path="/notes"]').click();
  await expect(pinned.locator(".files-preview")).toBeVisible();

  // Closing the split leaves one surface.
  await runIntent(page, "split off");
  await expect(page.locator(".stage")).not.toHaveAttribute("data-split", "true");
  await expect(pinned).toHaveAttribute("data-state", "background");
  assertNoErrors();
});

test("a file dragged onto the rail opens the module with that path", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator('.files-tree-body [data-path="/notes"]').click();
  const row = page.locator('.files-tree-body [data-path="/notes/Welcome.md"]');
  await expect(row).toBeVisible();

  await page.dragAndDrop(
    '.files-tree-body [data-path="/notes/Welcome.md"]',
    '.rail-item[data-app="notes"]',
  );

  // Notes is active with that file: its title is the file's.
  await expect(page.locator('.stage-layer[data-app="notes"]')).toHaveAttribute("data-state", "active");
  await expect(page.locator(".notes-path")).toContainText("/notes/Welcome.md");
  assertNoErrors();
});
