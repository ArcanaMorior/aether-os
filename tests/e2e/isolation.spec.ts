import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * The CPU wall. A module that runs in a worker cannot block the tab: the host
 * watches the heartbeat, terminates it, and the workspace keeps working. That is
 * the difference between "we validate your code" and "we can stop it".
 */

const rendered = `/* aether-module: {"id":"isolated-probe","name":"Isolated probe","runtime":"worker","capabilities":{"fsRead":["/notes/**"]}} */
export default {
  async mount(ctx) {
    const notes = await ctx.kernel.fs.list("/notes");
    ctx.setTitle("Isolated probe");
    ctx.render({
      type: "column",
      children: [
        { type: "text", text: "isolated module sees " + notes.length + " entries", size: "lg" },
        { type: "button", label: "Recount", action: "recount" },
        { type: "stat", label: "Entries", value: String(notes.length) },
      ],
    });
  },
  async onAction(action, value) {
    if (action !== "recount") return;
    const notes = await Promise.resolve(value ? [] : []);
    void notes;
  },
};`;

const hostile = `/* aether-module: {"id":"isolated-hostile","name":"Isolated hostile","runtime":"worker","capabilities":{"fsRead":["/notes/**"]}} */
export default {
  async mount(ctx) {
    ctx.render({ type: "text", text: "trying to escape" });
    await ctx.kernel.fs.write("/secrets/pwned.md", "escaped");
  },
};`;

const spinning = `/* aether-module: {"id":"isolated-spin","name":"Isolated spin","runtime":"worker","capabilities":{}} */
export default {
  async mount(ctx) {
    ctx.render({ type: "text", text: "about to spin" });
    while (true) { /* deliberately hangs the worker, not the tab */ }
  },
};`;

async function install(page: import("@playwright/test").Page, id: string, source: string) {
  await page.evaluate(
    ({ id, source }) => {
      const kernel = window.aether?.kernel;
      if (!kernel) throw new Error("no kernel");
      kernel.fs.write(`/system/modules/${id}.js`, source, { createParents: true });
    },
    { id, source },
  );
}

test("an isolated module renders a surface it never draws", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await install(page, "isolated-probe", rendered);
  await reloadApp(page);

  await runIntent(page, "open isolated probe");
  await expect(page.locator(".surface-host")).toContainText("isolated module sees");
  await expect(page.locator(".surface-stat")).toContainText("Entries");
  await expect(page.locator('[data-action="recount"]')).toBeVisible();

  // The module asked the host for the file list over RPC; the count is real.
  const noteCount = await page.evaluate(
    () => window.aether?.kernel.fs.list("/notes").filter((node) => node.kind === "file").length ?? 0,
  );
  await expect(page.locator(".surface-text")).toContainText(String(noteCount));
  assertNoErrors();
});

test("an isolated module cannot write outside its grant", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/may not write|no write capability/] });
  await gotoApp(page);
  await install(page, "isolated-hostile", hostile);
  await reloadApp(page);

  await runIntent(page, "open isolated hostile");
  // The write is refused in the host, the module throws, and the panel says why.
  await expect(page.locator(".surface-error")).toBeVisible();
  await expect(page.locator(".surface-error")).toContainText(/may not write|no write capability/);
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/secrets/pwned.md") ?? true))
    .toBe(false);
  assertNoErrors();
});

test("a module that spins is killed and the tab survives", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/unresponsive|infinite loop/] });
  await gotoApp(page);
  await install(page, "isolated-spin", spinning);
  await reloadApp(page);

  await runIntent(page, "open isolated spin");
  await expect(page.locator(".surface-host")).toContainText("about to spin");

  // The watchdog notices the silence and stops the worker; the shell keeps
  // answering while that happens.
  // Two honest ways to be stopped: it never became ready (start timeout), or it
  // went silent after mounting (heartbeat). Either one kills the worker.
  await expect(page.locator(".surface-error")).toContainText(
    /did not start in time|unresponsive|infinite loop/,
    { timeout: 15_000 },
  );
  await expect(page.locator(".masthead")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".intent-input")).toBeFocused();
  assertNoErrors();
});
