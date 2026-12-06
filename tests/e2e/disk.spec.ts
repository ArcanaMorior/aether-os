import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

/**
 * Real files on disk. The File System Access API is stubbed where it exists so
 * the native path is exercised in every browser; deleting it exercises the
 * `<input type=file>` / download fallback a Firefox or Safari user gets.
 */

const row = (page: import("@playwright/test").Page, path: string) =>
  page.locator(`.files-tree-body [data-path="${path}"]`);

test("imports picked files into the current folder", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showOpenFilePicker = async () => [
      {
        getFile: async () =>
          new File(["# From disk\n\nPicked outside the browser.\n"], "from-disk.md", {
            type: "text/markdown",
          }),
      },
      {
        getFile: async () => new File(["same name"], "from-disk.md", { type: "text/markdown" }),
      },
    ];
  });
  await gotoApp(page);
  await openModule(page, 2, "files");

  await page.locator('[data-role="disk-import"]').click();

  await expect(page.locator(".toast-message").filter({ hasText: "Imported 2 file(s)" })).toBeVisible();
  await page.locator(".files-filter").fill("from-disk");
  await expect(row(page, "/from-disk.md")).toBeVisible();
  // The second file with the same name lands beside it, not on top of it.
  await expect(row(page, "/from-disk 2.md")).toBeVisible();
  await page.locator('.files-tree-body [data-path="/from-disk.md"]').click();
  await expect(page.locator(".files-preview")).toContainText("Picked outside the browser");
  assertNoErrors();
});

test("saves the selected file through the native save dialog", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write: async (blob: Blob) => {
          w.__savedText = await blob.text();
        },
        close: async () => undefined,
      }),
    });
  });
  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator(".files-filter").fill("Welcome");
  await page.locator('.files-tree-body [data-path="/notes/Welcome.md"]').click();
  await page.locator('[data-role="disk-save"]').click();

  await expect(page.locator(".toast-message").filter({ hasText: "Saved Welcome.md" })).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as Record<string, string>).__savedText ?? ""))
    .toContain("Welcome to AETHER");
  assertNoErrors();
});

test("falls back to a file input and a download without the File System Access API", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await gotoApp(page);
  await openModule(page, 2, "files");

  const chooserPromise = page.waitForEvent("filechooser");
  await page.locator('[data-role="disk-import"]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "fallback.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Fallback path\n"),
  });
  await expect(page.locator(".toast-message").filter({ hasText: "Imported 1 file(s)" })).toBeVisible();

  await page.locator(".files-filter").fill("fallback");
  await page.locator('.files-tree-body [data-path="/fallback.md"]').click();
  // No native API: the button offers a download, and it really downloads.
  await expect(page.locator('[data-role="disk-save"]')).toContainText("Download");
  const downloadPromise = page.waitForEvent("download");
  await page.locator('[data-role="disk-save"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("fallback.md");
  assertNoErrors();
});
