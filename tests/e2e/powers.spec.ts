import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, runIntent, waitForShell } from "./helpers";

/**
 * The four powers, as the operator meets them: ask, explain, compose, act.
 */

test("the intent bar answers a query, not just a search", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.fs.write("/notes/Oggi.md", "# Oggi\n\n- [ ] tetto #oggi\n", { createParents: true });
    kernel.fs.write("/notes/Altro.md", "# Altro\n\n- [x] fatto #casa\n", { createParents: true });
    kernel.index.rebuild();
  });

  await waitForShell(page);
  await page.keyboard.press("Control+k");
  const input = page.locator(".intent-input");
  await expect(input).toBeFocused();
  await input.fill("tag:oggi");
  await expect(page.locator('.intent-result[data-kind="result"]').first()).toContainText("/notes/Oggi.md");
  // The seeded welcome note also carries #oggi, so the count is not the point.
  await expect(page.locator(".intent-result").filter({ hasText: "/notes/Oggi.md" })).toHaveCount(1);

  // Adding state:done must stop the query from matching that file. Other
  // providers (modules, fuzzy files) may still answer — this is one bar.
  await input.fill("tag:oggi state:done");
  await expect(page.locator(".intent-result").filter({ hasText: "/notes/Oggi.md" })).toHaveCount(0);
  await expect(page.locator(".intent-results")).not.toContainText("/notes/Oggi.md");
  assertNoErrors();
});

test("a write made by a rule is explained by the audit panel", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const rule = kernel.rules.save({
      name: "Oggi",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });
    if (typeof rule === "string") throw new Error(rule);
    kernel.fs.write("/notes/Tetto.md", "#oggi: sistemare", { createParents: true });
  });

  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Oggi.md") ?? false))
    .toBe(true);

  await runIntent(page, "why");
  const panel = page.locator(".audit-dialog");
  await expect(panel).toBeVisible();
  const row = panel.locator(".audit-row").filter({ hasText: "/notes/Oggi.md" }).first();
  await expect(row).toBeVisible();
  await expect(row.locator(".audit-cause")).toContainText("rule · Oggi");
  await page.keyboard.press("Escape");
  assertNoErrors();
});

test("the bridge reports the truth when it is not there", async ({ page }) => {
  // Probing a port with nothing listening logs a refused connection: that is the
  // state under test, not a defect.
  const assertNoErrors = errorGuard(page, {
    // Firefox words the refusal differently; the state under test is exactly
    // "nothing is listening on that port".
    ignore: [
      /ERR_CONNECTION_REFUSED/i,
      /Failed to fetch/i,
      /NetworkError/i,
      /Cross-Origin Request Blocked/i,
      /Connection refused/i,
      /Could not connect/i,
    ],
  });
  await gotoApp(page);
  await runIntent(page, "bridge");
  await expect(
    page.locator(".toast-message").filter({ hasText: /No bridge on 127\.0\.0\.1|not paired/ }),
  ).toBeVisible();
  assertNoErrors();
});

test("capabilities refuse a rule that reaches outside its surface", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.capabilities.save({ allow: { "rule:Bounded": ["/notes/**"] }, openByDefault: false });
    kernel.rules.save({
      name: "Bounded",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "append", path: "/secrets/leak.md", template: "{text}" }],
    });
    kernel.fs.write("/notes/in.md", "segreto", { createParents: true });
  });

  await expect(page.locator(".toast-message").filter({ hasText: "blocked" })).toBeVisible();
  const leaked = await page.evaluate(() => window.aether?.kernel.fs.exists("/secrets/leak.md") ?? true);
  expect(leaked).toBe(false);
  assertNoErrors();
});

test("the audit shows the chain, and a rule can be isolated from it", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const rule = kernel.rules.save({
      name: "Catena",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#catena" },
      actions: [{ kind: "append", path: "/notes/Catena.md", template: "- {text}" }],
    });
    if (typeof rule === "string") throw new Error(rule);
    kernel.fs.write("/notes/Origine.md", "- [ ] inizio #catena\n", { createParents: true });
  });

  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Catena.md") ?? false))
    .toBe(true);

  await runIntent(page, "why");
  const panel = page.locator(".audit-dialog");
  await expect(panel).toBeVisible();

  // The write made by the rule carries the chain that produced it.
  const entry = panel.locator(".audit-entry").filter({ hasText: "/notes/Catena.md" }).first();
  await expect(entry).toBeVisible();
  const chain = entry.locator('[data-role="audit-chain"]');
  await expect(chain).toBeVisible();
  await expect(chain).toContainText("/notes/Origine.md");

  // Isolating disables the rule; the writes it already made stay.
  await entry.locator('[data-role="audit-isolate"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Isolated" })).toBeVisible();
  const state = await page.evaluate(() => ({
    enabled: window.aether?.kernel.rules.list()[0]?.enabled ?? true,
    kept: window.aether?.kernel.fs.exists("/notes/Catena.md") ?? false,
  }));
  expect(state.enabled).toBe(false);
  expect(state.kept).toBe(true);
  assertNoErrors();
});
