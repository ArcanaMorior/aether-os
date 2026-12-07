import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, reloadApp, waitForShell } from "./helpers";

/**
 * A live flow is the desktop behaving like a dataflow engine: the source module
 * publishes, the chain runs, the dock shows the result — and the target module
 * does not have to exist at all.
 */
test("a live flow runs with its target module closed and survives a reload", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  // A recipe whose target (digest) is never opened.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const saved = kernel.recipes.save({
      name: "Open todos",
      from: "notes::out::note",
      to: "digest::in::pattern",
      transform: "grep:- [ ] | first:3",
    });
    if (typeof saved === "string") throw new Error(saved);
    kernel.recipes.setLive(saved.id, true);
  });

  await openModule(page, 1, "notes");
  const dock = page.locator('[data-role="instruments"]');
  await expect(dock).toBeVisible();
  // The sample workspace ships with a lens, so the first row is not the flow:
  // identify it by its own name.
  const flow = dock.locator(".inst-block").filter({ hasText: "Open todos" });
  await expect(flow.locator(".inst-name")).toHaveText("Open todos");

  // Typing in the note publishes; the dock updates without any other module.
  const textarea = page.locator(".notes-textarea");
  const before = await textarea.inputValue();
  await textarea.fill(`${before}\n- [ ] TODO: live check\n- [ ] TODO: second\n- [x] TODO: done`);
  await expect
    .poll(async () => dock.locator('[data-role="flow-value"]').first().textContent(), { timeout: 8_000 })
    .toContain("- [ ] TODO: live check");

  // The target module is genuinely not mounted.
  await expect(page.locator('.stage-layer[data-app="digest"]')).toHaveCount(0);

  // The flow is workspace data: it is still live after a reload.
  await reloadApp(page);
  await waitForShell(page);
  const live = await page.evaluate(() => window.aether?.kernel.recipes.liveRecipes().map((recipe) => recipe.name) ?? []);
  expect(live).toEqual(["Open todos"]);
  await expect(page.locator('[data-role="instruments"]')).toBeVisible();
  assertNoErrors();
});

test("switching a flow off from the dock stops it", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const saved = kernel.recipes.save({ name: "Shout", from: "notes::out::note", to: "terminal::in::stream", transform: "upper" });
    if (typeof saved === "string") throw new Error(saved);
    kernel.recipes.setLive(saved.id, true);
  });

  await openModule(page, 1, "notes");
  const dock = page.locator('[data-role="instruments"]');
  const flowBlock = dock.locator(".inst-block").filter({ hasText: "Shout" });
  await expect(flowBlock).toHaveCount(1);

  await flowBlock.locator(".inst-remove").click();
  await expect(page.locator(".toast-message").filter({ hasText: "Flow stopped" })).toBeVisible();
  await expect(flowBlock).toHaveCount(0);
  const live = await page.evaluate(() => window.aether?.kernel.recipes.liveRecipes().length ?? -1);
  expect(live).toBe(0);
  assertNoErrors();
});
