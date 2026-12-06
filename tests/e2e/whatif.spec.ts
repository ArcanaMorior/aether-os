import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent } from "./helpers";

/**
 * The retroactive check: a rule is judged on the past before it is trusted with
 * the future. Nothing is written by the dry run — the timeline is only read.
 */
test("a rule is replayed against the timeline before it is enabled", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const setup = await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    // Three past changes that the rule would match, two of them identical.
    kernel.fs.write("/notes/Retro-a.md", "- [ ] tetto #oggi\n", { createParents: true });
    kernel.history.flush();
    kernel.fs.write("/notes/Retro-b.md", "- [ ] tetto #oggi\n", { createParents: true });
    kernel.history.flush();
    kernel.fs.write("/notes/Retro-c.md", "- [ ] altro #oggi\n", { createParents: true });
    kernel.history.flush();

    const rule = kernel.rules.save({
      name: "Retro",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });
    if (typeof rule === "string") throw new Error(rule);
    kernel.rules.setEnabled(rule.id, false);
    return { ruleId: rule.id, changes: kernel.history.changes().length };
  });
  expect(setup.changes).toBeGreaterThanOrEqual(3);

  await runIntent(page, "whatif Retro");
  const dialog = page.locator(".whatif-dialog");
  await expect(dialog).toBeVisible();

  const values = dialog.locator(".whatif-value");
  await expect(values.nth(2)).toHaveText("3"); // would match
  await expect(values.nth(3)).toHaveText("3"); // would write
  await expect(values.nth(4)).toHaveText("1"); // one duplicate pair

  await expect(dialog.locator(".whatif-risks")).toContainText("duplicate");
  await expect(dialog.locator(".whatif-row")).toHaveCount(3);
  await expect(dialog.locator('.whatif-row[data-duplicate="true"]')).toHaveCount(1);

  // Nothing was written by the dry run.
  const inbox = await page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Oggi.md") ?? true);
  expect(inbox).toBe(false);

  // The verdict is one click from the decision.
  await dialog.locator('[data-role="whatif-enable"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Rule enabled" })).toBeVisible();
  const enabled = await page.evaluate(() => window.aether?.kernel.rules.list()[0]?.enabled ?? false);
  expect(enabled).toBe(true);
  assertNoErrors();
});

test("a rule that would never have fired says so", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const rule = kernel.rules.save({
      name: "Never",
      when: { on: "fs:change", path: "/nowhere/**", contains: "impossible" },
      actions: [{ kind: "notify", template: "x" }],
    });
    if (typeof rule === "string") throw new Error(rule);
    kernel.fs.write("/notes/Quiet.md", "niente", { createParents: true });
    kernel.history.flush();
  });

  await runIntent(page, "whatif Never");
  const dialog = page.locator(".whatif-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".whatif-risks")).toContainText("No past change matches");
  await expect(dialog.locator(".whatif-row")).toHaveCount(0);
  assertNoErrors();
});
