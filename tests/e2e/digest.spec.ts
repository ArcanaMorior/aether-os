import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, waitForShell } from "./helpers";

/**
 * The moment this module exists for: every task in the workspace in one list,
 * ticked in place, with the tick becoming a real file write.
 */
test("ticking a task from the digest rewrites the file that owns it", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await waitForShell(page);

  const path = "/notes/Groceries.md";
  await page.evaluate((target) => {
    window.aether?.kernel.fs.write(
      target,
      "# Groceries\n\n- [ ] TODO: buy coffee\n- [ ] TODO: pay the rent\n- [x] TODO: done already\n",
      { createParents: true },
    );
  }, path);

  await openModule(page, 7, "digest");
  await expect(page.locator(".digest-app")).toBeVisible();
  await expect(page.locator(".digest-count")).toHaveText("3");
  await expect(page.locator('[data-role="digest-toggle"]')).toHaveCount(3);

  // Tick the task by its text: "the first unticked row" changes identity as
  // soon as the list re-renders, which is correct behaviour and a bad locator.
  const coffee = page.locator(".digest-row", { hasText: "buy coffee" });
  const coffeeBox = coffee.locator('[data-role="digest-toggle"]');
  await expect(coffeeBox).toHaveAttribute("aria-checked", "false");
  await coffeeBox.click();
  await expect(coffee).toHaveAttribute("data-done", "true");
  await expect(coffeeBox).toHaveAttribute("aria-checked", "true");
  // Durable effects, not the transient confirmation: the ticked row count is
  // what the user actually sees change.
  await expect(page.locator('.digest-row[data-done="true"]')).toHaveCount(2);

  // The file itself changed, line and marker only.
  const content = await page.evaluate((target) => window.aether?.kernel.fs.read(target), path);
  expect(content).toBe(
    "# Groceries\n\n- [x] TODO: buy coffee\n- [ ] TODO: pay the rent\n- [x] TODO: done already\n",
  );

  // And the change is in the timeline, like any other edit.
  const label = await page.evaluate(() => {
    const entries = window.aether?.kernel.history.timeline().entries ?? [];
    return entries.at(-1)?.label ?? "";
  });
  expect(label).toContain("Groceries");
  assertNoErrors();
});

test("the digest follows the workspace live and can be driven by a pipe", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await waitForShell(page);
  await openModule(page, 7, "digest");

  const query = page.locator('[data-role="digest-query"]');
  await expect(query).toHaveValue("TODO");

  // An edit elsewhere shows up without touching the digest.
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Later.md", "- [ ] TODO: water the plants\n", { createParents: true });
  });
  await expect(page.locator(".digest-group-path").filter({ hasText: "Later.md" })).toBeVisible();

  // A pipe can set what is collected: the module is composable, not closed.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    // The publish handle is kept on window so the test can fire a value.
    const publish = kernel.pipes.declareOutput(
      { id: "probe", name: "Probe" },
      { id: "text", name: "Text", kind: "text" },
    );
    const input = kernel.pipes.getState().inputs.find((port) => port.appId === "digest" && port.id === "pattern");
    if (!input) throw new Error("digest has no pattern input");
    const link = kernel.pipes.connect("probe::out::text", input.key);
    if (typeof link === "string") throw new Error(link);
    (window as unknown as { __probe?: (value: string) => void }).__probe = publish;
  });

  await page.evaluate(() => (window as unknown as { __probe: (value: string) => void }).__probe("plants"));
  await expect(query).toHaveValue("plants");
  await expect(page.locator(".digest-row")).toHaveCount(1);
  assertNoErrors();
});

test("a tick reaches the mounted folder on disk", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const disk: Record<string, string> = { "tasks.md": "# tasks\n\n- [ ] TODO: ship\n" };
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
        for (const key of Object.keys(disk)) {
          if (base && !key.startsWith(`${base}/`)) continue;
          const rest = base ? key.slice(base.length + 1) : key;
          if (!rest.includes("/")) yield fileHandle(rest, base);
        }
      },
      async getDirectoryHandle() {
        return dirHandle("sub", base);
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
    w.showDirectoryPicker = async () => dirHandle("mounted", "");
  });

  await gotoApp(page);
  await waitForShell(page);
  await openModule(page, 2, "files");
  await page.locator('[data-role="mount"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Mounted mounted read-only" })).toBeVisible();
  // This test is about the tick reaching the disk, so it opts into two-way.
  await page.locator('[data-role="mount-mode"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Two-way" })).toBeVisible();

  await openModule(page, 7, "digest");
  await expect(page.locator('[data-role="digest-toggle"]')).toHaveCount(1);
  await page.locator('[data-role="digest-toggle"]').first().click();

  // The write-through puts the tick on the real file.
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __disk: Record<string, string> }).__disk["tasks.md"]))
    .toContain("- [x] TODO: ship");
  assertNoErrors();
});
