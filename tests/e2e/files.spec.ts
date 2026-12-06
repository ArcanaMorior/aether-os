import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, runIntent } from "./helpers";

test("the tree is navigable with arrows, Home and End", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");

  const root = page.locator('.tree-item[data-path="/"]');
  await root.focus();
  await expect(root).toBeFocused();

  // Root is expanded by default: down goes to the first child directory.
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".files-meta-path")).toHaveText("/data");
  await expect(page.locator('.tree-item[data-path="/data"]')).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".files-meta-path")).toHaveText("/notes");
  await expect(page.locator('.tree-item[data-path="/notes"]')).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // Right expands the directory and lands on the first child.
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.tree-item[data-path="/notes"]')).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".files-meta-path")).toHaveText("/notes/Field notes.md");

  // Left returns to the parent, then collapses it.
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".files-meta-path")).toHaveText("/notes");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('.tree-item[data-path="/notes"]')).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  await page.keyboard.press("End");
  const lastPath = await page.locator(".files-meta-path").textContent();
  expect(lastPath?.startsWith("/")).toBe(true);
  await page.keyboard.press("Home");
  await expect(page.locator(".files-meta-path")).toHaveText("/");
  assertNoErrors();
});

test("a directory collapses by click and stays collapsed", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");

  const notes = page.locator('.tree-item[data-path="/notes"]');
  await notes.click();
  await expect(notes).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.tree-item[data-path="/notes/Welcome.md"]')).toHaveCount(1);

  await notes.click();
  await expect(notes).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator('.tree-item[data-path="/notes/Welcome.md"]')).toHaveCount(0);

  await notes.click();
  await expect(notes).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.tree-item[data-path="/notes/Welcome.md"]')).toHaveCount(1);
  assertNoErrors();
});

test("F2 renames a node in place and keeps the tree in sync", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() =>
    (window as unknown as { aether: { kernel: { fs: { write(path: string, text: string): void } } } })
      .aether.kernel.fs.write("/notes/Rename me.md", "# Rename me"),
  );
  await openModule(page, 2, "files");

  const target = page.locator('.tree-item[data-path="/notes/Rename me.md"]');
  await page.locator('.tree-item[data-path="/notes"]').click();
  await target.click();
  await expect(target).toBeFocused();
  await page.keyboard.press("F2");

  const input = page.locator(".tree-rename");
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Renamed file.md");
  await page.keyboard.press("Enter");

  const renamed = page.locator('.tree-item[data-path="/notes/Renamed file.md"]');
  await expect(renamed).toHaveCount(1);
  await expect(page.locator(".files-meta-path")).toHaveText("/notes/Renamed file.md");
  const exists = await page.evaluate(() => ({
    renamed: (
      window as unknown as { aether: { kernel: { fs: { exists(path: string): boolean } } } }
    ).aether.kernel.fs.exists("/notes/Renamed file.md"),
    original: (
      window as unknown as { aether: { kernel: { fs: { exists(path: string): boolean } } } }
    ).aether.kernel.fs.exists("/notes/Rename me.md"),
  }));
  expect(exists.renamed).toBe(true);
  expect(exists.original).toBe(false);
  assertNoErrors();
});

test("Escape cancels a rename and a name clash is refused", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() =>
    (window as unknown as { aether: { kernel: { fs: { write(path: string, text: string): void } } } })
      .aether.kernel.fs.write("/notes/Rename me.md", "# Rename me"),
  );
  await openModule(page, 2, "files");
  await page.locator('.tree-item[data-path="/notes"]').click();
  await page.locator('.tree-item[data-path="/notes/Rename me.md"]').click();

  await page.keyboard.press("F2");
  await page.locator(".tree-rename").fill("Discarded.md");
  await page.keyboard.press("Escape");
  await expect(page.locator(".tree-rename")).toHaveCount(0);
  await expect(page.locator('.tree-item[data-path="/notes/Rename me.md"]')).toHaveCount(1);

  await page.keyboard.press("F2");
  await page.locator(".tree-rename").fill("Welcome.md");
  await page.keyboard.press("Enter");
  await expect(page.locator(".tree-rename")).toBeVisible();
  await expect(page.locator(".toast").filter({ hasText: "already exists" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('.tree-item[data-path="/notes/Rename me.md"]')).toHaveCount(1);

  // The root is never renameable.
  await page.locator('.tree-item[data-path="/"]').click();
  await page.keyboard.press("F2");
  await expect(page.locator(".tree-rename")).toHaveCount(0);
  await expect(page.locator(".toast").filter({ hasText: "root cannot be renamed" })).toBeVisible();
  assertNoErrors();
});

test("Enter on a file opens it in Notes", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");

  await page.locator('.tree-item[data-path="/notes"]').click();
  const file = page.locator('.tree-item[data-path="/notes/Welcome.md"]');
  await file.click();
  await page.keyboard.press("Enter");

  await expect(page.locator('.stage-layer[data-app="notes"]')).toHaveAttribute(
    "data-state",
    "active",
  );
  await expect(page.locator(".notes-textarea")).toHaveValue(/Welcome to AETHER/);
  assertNoErrors();
});

test("rename is also reachable from the intent bar", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 2, "files");

  await page.locator('.tree-item[data-path="/notes"]').click();
  await page.locator('.tree-item[data-path="/notes/Welcome.md"]').click();
  await runIntent(page, "rename");

  await expect(page.locator(".tree-rename")).toBeVisible();
  await page.keyboard.press("Escape");
  assertNoErrors();
});
