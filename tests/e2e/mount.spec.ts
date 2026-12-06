import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

/**
 * A mounted folder is the difference between importing a copy and editing the
 * real thing, in both directions. The File System Access API is stubbed with an
 * in-page disk so the round trip is observable.
 */

const stub = () => {
  const w = window as unknown as Record<string, unknown>;
  const disk: Record<string, string> = {
    "README.md": "# Mounted repo\n\nEdited from the workspace.\n",
    "src/app.js": "console.log('mounted');\n",
  };
  w.__disk = disk;

  const fileHandle = (name: string, base: string) => {
    const path = base ? `${base}/${name}` : name;
    return {
      name,
      kind: "file" as const,
      getFile: async () => new File([disk[path] ?? ""], name, { type: "text/plain" }),
      createWritable: async () => {
        let buffer = "";
        return {
          write: async (data: Blob | string) => {
            buffer += typeof data === "string" ? data : await data.text();
          },
          close: async () => {
            disk[path] = buffer;
          },
        };
      },
    };
  };

  const dirHandle = (name: string, base: string) => ({
    name,
    kind: "directory" as const,
    async *values() {
      const dirs = new Set<string>();
      for (const key of Object.keys(disk)) {
        if (base && !key.startsWith(`${base}/`)) continue;
        const rest = base ? key.slice(base.length + 1) : key;
        const parts = rest.split("/");
        if (parts.length === 1) yield fileHandle(parts[0] ?? "", base);
        else dirs.add(parts[0] ?? "");
      }
      for (const dir of dirs) yield dirHandle(dir, base ? `${base}/${dir}` : dir);
    },
    async getDirectoryHandle(child: string, options?: { create?: boolean }) {
      const sub = base ? `${base}/${child}` : child;
      const exists = Object.keys(disk).some((key) => key.startsWith(`${sub}/`));
      if (!exists && !options?.create) throw new DOMException("missing", "NotFoundError");
      return dirHandle(child, sub);
    },
    async getFileHandle(child: string, options?: { create?: boolean }) {
      const sub = base ? `${base}/${child}` : child;
      if (!(sub in disk) && !options?.create) throw new DOMException("missing", "NotFoundError");
      if (!(sub in disk)) disk[sub] = "";
      return fileHandle(child, base);
    },
    async removeEntry(child: string) {
      delete disk[base ? `${base}/${child}` : child];
    },
    async queryPermission() {
      return "granted" as PermissionState;
    },
    async requestPermission() {
      return "granted" as PermissionState;
    },
  });

  w.showDirectoryPicker = async () => dirHandle("fake-repo", "");
};

test("mounts a folder, mirrors it and writes back to disk", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(stub);
  await gotoApp(page);
  await openModule(page, 2, "files");

  await page.locator('[data-role="mount"]').click();
  // Read-only by default: the folder comes in, the disk is untouched.
  await expect(
    page.locator(".toast-message").filter({ hasText: "Mounted fake-repo read-only" }),
  ).toBeVisible();
  await expect(page.locator('[data-role="mount-mode"]')).toHaveText(/read-only/i);

  // The mirror lives under /mnt/<slug> and behaves like any other directory.
  await expect(page.locator('.files-tree-body [data-path="/mnt/fake-repo"]')).toBeVisible();
  await page.locator('.files-tree-body [data-path="/mnt/fake-repo/README.md"]').click();
  await expect(page.locator(".files-preview")).toContainText("Mounted repo");

  // A write in the workspace must NOT reach the disk while read-only.
  await page.evaluate(() =>
    window.aether?.kernel.fs.write("/mnt/fake-repo/README.md", "rewritten from AETHER\n"),
  );
  await page.waitForTimeout(600);
  expect(
    await page.evaluate(() => (window as unknown as { __disk: Record<string, string> }).__disk["README.md"]),
  ).toBe("# Mounted repo\n\nEdited from the workspace.\n");

  // Turning it two-way is the operator's decision, and then it writes through.
  // (The switch governs changes from now on; it does not push the mirror out.)
  await page.locator('[data-role="mount-mode"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Two-way" })).toBeVisible();
  await page.evaluate(() =>
    window.aether?.kernel.fs.write("/mnt/fake-repo/README.md", "second edit, now on disk\n"),
  );
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __disk: Record<string, string> }).__disk["README.md"]))
    .toBe("second edit, now on disk\n");

  // Disk changes arrive on the next sync; the mount button doubles as "Sync".
  await page.evaluate(() => {
    const disk = (window as unknown as { __disk: Record<string, string> }).__disk;
    disk["notes/plan.md"] = "# plan\n";
  });
  await expect(page.locator('[data-role="mount"]')).toHaveAttribute("data-state", "mounted");
  await page.locator('[data-role="mount"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Synced fake-repo" })).toBeVisible();
  await page.locator(".files-filter").fill("plan");
  await expect(page.locator('.files-tree-body [data-path="/mnt/fake-repo/notes/plan.md"]')).toBeVisible();

  // Deleting in the workspace deletes on disk too.
  await page.evaluate(() => window.aether?.kernel.fs.remove("/mnt/fake-repo/src/app.js"));
  await expect
    .poll(async () => page.evaluate(() => "src/app.js" in (window as unknown as { __disk: Record<string, string> }).__disk))
    .toBe(false);

  assertNoErrors();
});

test("a browser without the folder picker says so instead of breaking", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
  });
  await gotoApp(page);
  await openModule(page, 2, "files");
  await page.locator('[data-role="mount"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "cannot mount folders" })).toBeVisible();
  assertNoErrors();
});
