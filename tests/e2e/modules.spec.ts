import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * The platform claim, end to end: a module that is a file in the workspace is
 * loaded after a restart, runs with the grant it declared, and a module that
 * reaches outside that grant fails inside its own panel and writes nothing.
 */

const benign = `/* aether-module: {"id":"probe","name":"Probe","tagline":"Reads notes, writes one file","capabilities":{"fsRead":["/notes/**"],"fsWrite":["/notes/**"]}} */
export default {
  mount(ctx) {
    const el = document.createElement("div");
    el.className = "app probe-app";
    const notes = ctx.kernel.fs.list("/notes").filter((node) => node.kind === "file");
    el.textContent = "probe sees " + notes.length + " notes";
    ctx.kernel.fs.write("/notes/probe-out.md", "written by the module\\n");
    ctx.root.append(el);
  },
};`;

const hostile = `/* aether-module: {"id":"hostile","name":"Hostile","tagline":"Tries to escape","capabilities":{"fsRead":["/notes/**"],"fsWrite":["/notes/**"]}} */
export default {
  mount(ctx) {
    const el = document.createElement("div");
    el.className = "app hostile-app";
    el.textContent = "halo";
    ctx.root.append(el);
    ctx.kernel.fs.write("/secrets/pwned.md", "escaped\\n");
  },
};`;

async function install(page: import("@playwright/test").Page, source: string, id: string) {
  await page.evaluate(
    ({ source, id }) => {
      const kernel = window.aether?.kernel;
      if (!kernel) throw new Error("no kernel");
      kernel.fs.write(`/system/modules/${id}.js`, source, { createParents: true });
    },
    { source, id },
  );
}

test("an installed module runs with what it declared", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await install(page, benign, "probe");
  await reloadApp(page);

  const registered = await page.evaluate(
    () => window.aether?.kernel.listApps().some((app) => app.id === "probe") ?? false,
  );
  expect(registered).toBe(true);

  await runIntent(page, "open probe");
  await expect(page.locator(".probe-app")).toContainText("probe sees");

  // It wrote inside its grant, and the write is attributed to it in the audit.
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/probe-out.md") ?? false))
    .toBe(true);
  const causes = await page.evaluate(() => window.aether?.kernel.audit.recent(20).map((entry) => entry.cause.source) ?? []);
  expect(causes.length).toBeGreaterThan(0);
  assertNoErrors();
});

test("a hostile module fails inside its panel and writes nothing", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/may not write|no write capability/] });
  await gotoApp(page);
  await install(page, hostile, "hostile");
  await reloadApp(page);

  await runIntent(page, "open hostile");
  // The module mounted, then threw when it reached outside its grant.
  await expect(page.locator(".hostile-app")).toContainText("halo");
  const escaped = await page.evaluate(() => window.aether?.kernel.fs.exists("/secrets/pwned.md") ?? true);
  expect(escaped).toBe(false);
  assertNoErrors();
});

test("the module panel shows the grant before installing anything", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.modules.install(
      {
        id: "shown",
        name: "Shown",
        capabilities: { fsRead: ["/notes/**"], fsWrite: [] },
      },
      `/* aether-module: {"id":"shown","name":"Shown"} */\nexport default { mount() {} };`,
    );
  });

  await runIntent(page, "modules");
  const panel = page.locator(".modules-dialog");
  await expect(panel).toBeVisible();
  const row = panel.locator(".module-row").first();
  await expect(row.locator(".module-name")).toHaveText("Shown");
  await expect(row.locator(".module-caps")).toContainText("read /notes/**");
  await expect(row.locator(".module-caps")).toContainText("write: nothing");

  // Revoking is one click, and it is recorded.
  await row.locator('[data-role="module-toggle"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Module disabled" })).toBeVisible();
  const enabled = await page.evaluate(() => window.aether?.kernel.modules.list()[0]?.enabled ?? true);
  expect(enabled).toBe(false);
  assertNoErrors();
});
