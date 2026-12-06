import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule, reloadApp, runIntent, waitForShell } from "./helpers";

/**
 * The two things that do not exist elsewhere on a desktop: a timeline you drag
 * (with branches you can switch) and a chain you save as a tool.
 */

test("scrubbing the rail moves the workspace in time", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await waitForShell(page);

  // Four distinct states, committed immediately.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    for (let i = 0; i < 4; i += 1) {
      kernel.fs.write(`/notes/time-${i}.md`, `# moment ${i}\n`);
      kernel.history.flush();
    }
  });

  const track = page.locator('[data-role="scrub-track"]');
  await expect(track).toBeVisible();
  await expect(page.locator(".scrub-label")).toContainText("/");

  const before = await page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? 0);
  // Home goes to the first state; the workspace really travels back.
  await track.focus();
  await page.keyboard.press("Home");
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? -1))
    .toBe(0);
  const after = await page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? 0);
  expect(after).toBeLessThan(before);
  await expect(page.locator(".scrub-distance")).toContainText(/differ|sincrono|sync/);

  // End returns to the present.
  await page.keyboard.press("End");
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? -1))
    .toBe(before);
  assertNoErrors();
});

test("a fork keeps both timelines and lets you switch", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await waitForShell(page);

  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    for (let i = 0; i < 3; i += 1) {
      kernel.fs.write(`/notes/branch-${i}.md`, `# ${i}\n`);
      kernel.history.flush();
    }
  });

  const track = page.locator('[data-role="scrub-track"]');
  await track.focus();
  await page.keyboard.press("Home");
  await expect.poll(async () => page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? -1)).toBe(0);

  await page.locator('[data-role="scrub-fork"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Forked at state" })).toBeVisible();

  const branches = await page.evaluate(() => window.aether?.kernel.history.branchesSummary() ?? []);
  expect(branches).toHaveLength(2);
  expect(branches.filter((branch) => branch.active)).toHaveLength(1);

  // The forked branch has the history up to that point, and can move on alone.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    kernel?.fs.write("/notes/only-here.md", "# branch\n");
    kernel?.history.flush();
  });
  const switched = await page.evaluate(() => {
    const history = window.aether?.kernel.history;
    const other = history?.branchesSummary().find((branch) => !branch.active);
    return other ? history?.switchBranch(other.id) : false;
  });
  expect(switched).toBe(true);
  const visible = await page.evaluate(() => window.aether?.kernel.fs.exists("/notes/only-here.md") ?? true);
  expect(visible).toBe(false);
  assertNoErrors();
});

test("a chain saved as a recipe survives a reload and runs from the intent bar", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 4, "terminal");
  await openModule(page, 6, "lab");

  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipeboard-dialog")).toBeVisible();
  await page.locator(".pipe-port[data-direction='out']").filter({ hasText: "Lab channel" }).click();
  await page.locator(".pipe-port[data-direction='in']").filter({ hasText: "Print stream" }).click();
  const ops = page.locator('[data-role="pipe-ops"]');
  await ops.fill("upper");
  await ops.press("Tab");
  await expect(page.locator(".toast-message").filter({ hasText: "Operators: upper" })).toBeVisible();
  await expect(page.locator('[data-role="pipe-ops"]')).toHaveValue("upper");

  await page.locator(".pipe-link-save").click();
  await expect(page.locator(".toast-message").filter({ hasText: "Recipe saved" })).toBeVisible();
  await expect(page.locator(".pipe-recipe-name").first()).toBeVisible();
  const name = (await page.locator(".pipe-recipe-name").first().textContent())?.trim();
  expect(name).toBeTruthy();
  await page.keyboard.press("Escape");

  // The recipe is workspace data: it survives a reload.
  await reloadApp(page);
  await waitForShell(page);
  const recipes = await page.evaluate(() => window.aether?.kernel.recipes.list() ?? []);
  expect(recipes.length).toBe(1);
  expect(recipes[0]?.transform).toBe("upper");

  // And it runs from the intent bar, wiring the link again.
  await runIntent(page, "recipe");
  await expect(page.locator(".toast-message").filter({ hasText: "Recipe running" })).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.pipes.getState().links.length ?? 0))
    .toBeGreaterThan(0);
  assertNoErrors();
});
