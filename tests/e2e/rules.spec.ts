import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

/**
 * A rule turns the workspace into a decision surface: write a note that matches
 * the condition, and something happens without anyone clicking.
 */
test("a rule appends to the inbox when a note matches", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const saved = kernel.rules.save({
      name: "Oggi",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
      cooldownMs: 250,
    });
    if (typeof saved === "string") throw new Error(saved);
  });

  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Tetto.md", "#oggi: sistemare il tetto", { createParents: true });
  });

  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Oggi.md") ?? false))
    .toBe(true);
  const inbox = await page.evaluate(() => window.aether?.kernel.fs.read("/notes/Oggi.md"));
  expect(inbox).toBe("- #oggi: sistemare il tetto\n");

  // A non-matching write changes nothing.
  await page.evaluate(() => window.aether?.kernel.fs.write("/notes/Quiet.md", "niente da fare", { createParents: true }));
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.aether?.kernel.fs.read("/notes/Oggi.md"))).toBe(inbox);
  assertNoErrors();
});

test("rules are visible, toggleable and stored in the workspace", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.rules.save({
      name: "Route",
      when: { on: "process:spawn", path: undefined },
      actions: [{ kind: "notify", template: "opened {app}" }],
    });
  });

  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipeboard-dialog")).toBeVisible();
  const row = page.locator(".pipe-rule").first();
  await expect(row.locator(".rule-name")).toHaveText("Route");
  await expect(row).toHaveAttribute("data-enabled", "true");

  await row.locator('[data-role="rule-toggle"]').click();
  await expect(page.locator(".pipe-rule").first()).toHaveAttribute("data-enabled", "false");
  await page.keyboard.press("Escape");

  // Persisted, and disabled after a reload.
  await page.reload();
  await page.waitForFunction(() => Boolean(window.aether?.shell));
  const rules = await page.evaluate(() =>
    window.aether?.kernel.rules.list().map((rule) => ({ name: rule.name, enabled: rule.enabled })) ?? [],
  );
  expect(rules).toEqual([{ name: "Route", enabled: false }]);
  assertNoErrors();
});

test("a rule that would loop stops instead of running away", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    // The action writes a file that also matches the condition.
    const saved = kernel.rules.save({
      name: "Self feeding",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "loop" },
      actions: [{ kind: "append", path: "/notes/Loop.md", template: "- loop {text}" }],
      cooldownMs: 250,
    });
    if (typeof saved === "string") throw new Error(saved);
  });

  for (let i = 0; i < 5; i += 1) {
    await page.evaluate((n) => window.aether?.kernel.fs.write(`/notes/LoopIn-${n}.md`, `loop ${n}`, { createParents: true }), i);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(600);

  const lines = await page.evaluate(() =>
    (window.aether?.kernel.fs.read("/notes/Loop.md") ?? "").split("\n").filter(Boolean),
  );
  // Five user writes, at most five appends: the runner's own writes never feed it.
  expect(lines.length).toBeLessThanOrEqual(5);
  expect(lines.length).toBeGreaterThan(0);
  assertNoErrors();
});
