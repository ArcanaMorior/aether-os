import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * Updates are a trust event, not a download: the panel shows the new version and
 * the capability it *gains* before anything is installed.
 */
const MODULE = `/* aether-module: {"id":"kanban","name":"Kanban","version":"1.1.0","capabilities":{"fsRead":["/notes/**"],"fsWrite":["/notes/**"]}} */
export default { mount(ctx) { ctx.render({ type: "text", text: "kanban v1.1" }); } };`;

const CATALOG = JSON.stringify({
  name: "Officina",
  modules: [
    {
      id: "kanban",
      name: "Kanban",
      url: "https://modules.example/kanban.js",
      version: "1.1.0",
      capabilities: { fsRead: ["/notes/**"], fsWrite: ["/notes/**"] },
    },
  ],
});

test("a catalog update shows the capability it gains before installing", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/Cross-Origin|CORS|Failed to load resource/] });
  await page.addInitScript(({ catalog, module }) => {
    // The catalog and the module come from the network in real life; here they
    // come from a stub so the flow is what is under test.
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.endsWith("catalog.json")) return new Response(catalog, { status: 200 });
      if (url.endsWith("kanban.js")) return new Response(module, { status: 200 });
      return original(input, init);
    };
  }, { catalog: CATALOG, module: MODULE });

  await gotoApp(page);
  // An older kanban is installed.
  await page.evaluate(() => {
    window.aether?.kernel.modules.install(
      { id: "kanban", name: "Kanban", version: "1.0.0", capabilities: { fsRead: ["/notes/**"] } },
      '/* aether-module: {"id":"kanban","name":"Kanban","version":"1.0.0"} */\nexport default { mount() {} };',
    );
  });

  await runIntent(page, "modules");
  const panel = page.locator(".modules-dialog");
  await expect(panel).toBeVisible();
  await panel.locator('[data-role="catalog-check-open"]').click();

  const sheet = page.locator(".modules-consent").last();
  await sheet.locator('[data-role="catalog-url"]').fill("https://modules.example/catalog.json");
  await sheet.locator('[data-role="catalog-check"]').click();

  const row = sheet.locator(".catalog-row").first();
  await expect(row).toContainText("Kanban");
  await expect(row).toContainText("1.0.0 → 1.1.0");
  // The delta is the point: the update adds write access.
  await expect(row.locator(".catalog-delta")).toContainText("write /notes/**");
  await expect(row.locator(".catalog-delta")).toHaveAttribute("data-grows", "true");

  // Updating goes through the ordinary consent, showing the grant.
  await row.locator('[data-role="catalog-update"]').click();
  await expect(page.locator(".modules-consent").filter({ hasText: "write /notes/**" })).toBeVisible();
  await page.locator('[data-role="module-install-confirm"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Installed Kanban" })).toBeVisible();
  assertNoErrors();
});
