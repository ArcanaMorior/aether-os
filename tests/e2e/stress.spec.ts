import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

const MODULES = [
  { index: 1, app: "notes", root: ".notes-app" },
  { index: 2, app: "files", root: ".files-app" },
  { index: 3, app: "monitor", root: ".monitor-app" },
  { index: 4, app: "terminal", root: ".terminal-app" },
  { index: 5, app: "settings", root: ".settings-app" },
  { index: 6, app: "lab", root: ".lab-app" },
] as const;

test("opening and closing every module repeatedly leaks nothing", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await expect(page.locator(".notes-app")).toBeVisible();
  // Start from an empty stage: the boot module contributes module-scoped
  // commands, and the baseline must not depend on which module is open.
  await page.keyboard.press("Control+w");
  await expect(page.locator(".stage-layer")).toHaveCount(0);

  const baseline = await page.evaluate(() => {
    const kernel = (window as unknown as { aether: { kernel: KernelProbe } }).aether.kernel;
    return {
      intents: kernel.intents.all().length,
      domNodes: document.querySelectorAll("*").length,
    };
  });

  for (let round = 0; round < 5; round += 1) {
    for (const module of MODULES) {
      await page.keyboard.press(`Alt+${module.index}`);
      await expect(page.locator(module.root)).toBeVisible();
      await expect(page.locator(".stage-layer[data-state='active']")).toHaveCount(1);
      await page.keyboard.press("Control+w");
      await expect(page.locator(".stage-layer")).toHaveCount(0);
    }
  }

  const after = await page.evaluate(() => {
    const kernel = (window as unknown as { aether: { kernel: KernelProbe } }).aether.kernel;
    return {
      intents: kernel.intents.all().length,
      processes: kernel.processes.list().length,
      domNodes: document.querySelectorAll("*").length,
    };
  });

  expect(after.processes).toBe(0);
  expect(after.intents).toBe(baseline.intents);
  expect(after.domNodes).toBeLessThan(baseline.domNodes + 200);
  assertNoErrors();
});

test("the terminal survives 10,000 output lines with a bounded DOM", async ({ page }) => {
  // WebKit takes ~20 s for five thousand synchronous commands; allow headroom.
  test.slow();
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await page.keyboard.press("Alt+4");
  await expect(page.locator(".terminal-app")).toBeVisible();

  const stats = await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>(".terminal-input");
    const form = input?.closest("form");
    const output = document.querySelector<HTMLElement>(".terminal-output");
    if (!input || !form || !output) throw new Error("terminal is not mounted");
    const started = performance.now();
    // Each pwd prints a command line plus its output.
    for (let index = 0; index < 5_000; index += 1) {
      input.value = "pwd";
      form.requestSubmit();
    }
    return {
      ms: Math.round(performance.now() - started),
      printed: 5_000 * 2,
      elements: output.childElementCount,
    };
  });

  expect(stats.elements).toBeLessThanOrEqual(360);
  expect(stats.elements).toBeGreaterThan(0);

  await page.locator(".terminal-input").fill("pwd");
  await page.keyboard.press("Enter");
  await expect(page.locator(".terminal-output .terminal-line").last()).toContainText("/");
  assertNoErrors();
});

interface KernelProbe {
  intents: { all(): unknown[] };
  processes: { list(): unknown[] };
}
