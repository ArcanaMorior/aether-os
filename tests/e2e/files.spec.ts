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

test("a mounted folder shows its images and PDFs, read-only", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/Failed to load resource/] });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    /* A real 1 × 1 PNG, not a truncated header: WebKit gives an image it cannot
       decode a zero-sized box, so "the preview is visible" was only provable on the
       engine that paints a broken-image placeholder. The bytes are small; being
       decodable is the point. */
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 120, 156, 99, 96, 96, 96, 0, 0, 0, 4, 0, 1, 246, 23, 56, 85, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    const disk: Record<string, Uint8Array> = { "photo.png": png, "manual.pdf": new Uint8Array([37, 80, 68, 70]) };
    const texts: Record<string, string> = { "notes.md": "# text side\n" };
    w.__disk = { disk, texts };
    const fileHandle = (name: string, base: string, binary: boolean) => {
      const path = base ? `${base}/${name}` : name;
      // The bytes matter for the preview, not only for the listing: a placeholder
      // string is not an image, and an image that fails to decode has no area on
      // WebKit (Chromium paints a broken-image box, so the placeholder "passed").
      const bytes = binary ? disk[path] : undefined;
      const payload = bytes
        ? new Blob([new Uint8Array(bytes)], { type: name.endsWith(".pdf") ? "application/pdf" : "image/png" })
        : new Blob([texts[path] ?? ""], { type: "text/plain" });
      return {
        name,
        kind: "file" as const,
        getFile: async () => new File([payload], name),
        createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
      };
    };
    const dirHandle = (name: string, base: string) => ({
      name,
      kind: "directory" as const,
      async *values() {
        for (const key of Object.keys(disk)) {
          const rest = base ? key.slice(base.length + 1) : key;
          if (!rest.includes("/") && (base ? key.startsWith(`${base}/`) : true)) yield fileHandle(rest, base, true);
        }
        for (const key of Object.keys(texts)) {
          const rest = base ? key.slice(base.length + 1) : key;
          if (!rest.includes("/") && (base ? key.startsWith(`${base}/`) : true)) yield fileHandle(rest, base, false);
        }
      },
      async getDirectoryHandle(child: string) {
        return dirHandle(child, base ? `${base}/${child}` : child);
      },
      async getFileHandle(child: string) {
        const path = base ? `${base}/${child}` : child;
        return fileHandle(child, base, path in disk);
      },
      async removeEntry() {
        return;
      },
      async queryPermission() {
        return "granted" as PermissionState;
      },
      async requestPermission() {
        return "granted" as PermissionState;
      },
    });
    w.showDirectoryPicker = async () => dirHandle("media", "");
  });

  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator('[data-role="mount"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "read-only" })).toBeVisible();

  // The mount is expanded when it is selected, so its children are already
  // visible: clicking the folder would collapse it.
  const photo = page.locator('.files-tree-body [data-path="/mnt/media/photo.png"]');
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute("data-binary", "true");

  await photo.click();
  await expect(page.locator(".files-image")).toBeVisible();
  await expect(page.locator(".files-meta-actions")).toContainText(/B|KB/);

  await page.locator('.files-tree-body [data-path="/mnt/media/manual.pdf"]').click();
  await expect(page.locator(".files-pdf")).toBeVisible();
  assertNoErrors();
});

test("a mounted binary can be kept in the workspace, and survives the unmount", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/Failed to load resource/] });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const disk: Record<string, string> = { "photo.png": "binary-image-bytes" };
    w.__disk = disk;
    const fileHandle = (name: string, base: string) => {
      const path = base ? `${base}/${name}` : name;
      return {
        name,
        kind: "file" as const,
        getFile: async () => new File([new Blob([disk[path] ?? ""])], name),
        createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
      };
    };
    const dirHandle = (name: string, base: string) => ({
      name,
      kind: "directory" as const,
      async *values() {
        for (const key of Object.keys(disk)) yield fileHandle(key, base);
      },
      async getDirectoryHandle(child: string) {
        return dirHandle(child, base ? `${base}/${child}` : child);
      },
      async getFileHandle(child: string) {
        return fileHandle(child, base);
      },
      async removeEntry() {
        return;
      },
      async queryPermission() {
        return "granted" as PermissionState;
      },
      async requestPermission() {
        return "granted" as PermissionState;
      },
    });
    w.showDirectoryPicker = async () => dirHandle("media", "");
  });

  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator('[data-role="mount"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "read-only" })).toBeVisible();

  await page.locator('.files-tree-body [data-path="/mnt/media/photo.png"]').click();
  await page.locator('[data-role="blob-keep"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Kept photo.png" })).toBeVisible();

  // It is now workspace data: a content-addressed file under /system/blobs.
  const stored = await page.evaluate(() =>
    window.aether?.kernel.blobs.list().map((blob) => blob.ref) ?? [],
  );
  expect(stored).toHaveLength(1);
  const hash = stored[0]?.replace("aether://blob/", "") ?? "";
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(await page.evaluate((h) => window.aether?.kernel.blobs.has(h) ?? false, hash)).toBe(true);

  // Unmount: the copy outlives the folder it came from.
  await runIntent(page, "files: unmount the folder");
  expect(await page.evaluate((h) => window.aether?.kernel.blobs.has(h) ?? false, hash)).toBe(true);
  assertNoErrors();
});
