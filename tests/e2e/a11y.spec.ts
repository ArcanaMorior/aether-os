import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

const TAGS = ["wcag2a", "wcag2aa"];

async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target.join(" "),
      summary: node.failureSummary,
    })),
  }));
}

test("the boot workspace has no serious accessibility violations", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await expect(page.locator(".notes-app")).toBeVisible();
  const found = await violations(page);
  expect(found, JSON.stringify(found, null, 2)).toEqual([]);
  assertNoErrors();
});

test("the intent bar and pipeboard are accessible", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.keyboard.press("Control+k");
  const palette = await violations(page);
  expect(palette, JSON.stringify(palette, null, 2)).toEqual([]);
  await page.keyboard.press("Escape");

  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipeboard-dialog")).toBeVisible();
  const pipeboard = await violations(page);
  expect(pipeboard, JSON.stringify(pipeboard, null, 2)).toEqual([]);
  assertNoErrors();
});

test("settings and the lab stay accessible", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await openModule(page, 5, "settings");
  const settings = await violations(page);
  expect(settings, JSON.stringify(settings, null, 2)).toEqual([]);

  await openModule(page, 6, "lab");
  const lab = await violations(page);
  expect(lab, JSON.stringify(lab, null, 2)).toEqual([]);
  assertNoErrors();
});

test("the surfaces added later are accessible too", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  // A rule to make the audit and what-if panels say something.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    kernel.rules.save({
      name: "Oggi",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });
    kernel.fs.write("/notes/A11y.md", "- [ ] tessera #oggi\n", { createParents: true });
    kernel.lenses.save({ query: "tag:oggi state:open", name: "Oggi" });
  });
  await expect(page.locator('[data-role="instruments"]')).toBeVisible();

  const dock = await violations(page);
  expect(dock, JSON.stringify(dock, null, 2)).toEqual([]);

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("why");
  await page.keyboard.press("Enter");
  await expect(page.locator(".audit-dialog")).toBeVisible();
  const audit = await violations(page);
  expect(audit, JSON.stringify(audit, null, 2)).toEqual([]);
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("whatif Oggi");
  await page.keyboard.press("Enter");
  await expect(page.locator(".whatif-dialog")).toBeVisible();
  const whatif = await violations(page);
  expect(whatif, JSON.stringify(whatif, null, 2)).toEqual([]);
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("modules");
  await page.keyboard.press("Enter");
  await expect(page.locator(".modules-dialog")).toBeVisible();
  const modules = await violations(page);
  expect(modules, JSON.stringify(modules, null, 2)).toEqual([]);
  assertNoErrors();
});
