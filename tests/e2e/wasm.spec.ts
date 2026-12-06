import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * A WebAssembly module is a real program, with the host's memory as its quota and
 * the same capability check on every write. And a module that never returns is
 * stopped by the worker watchdog, not by the tab dying.
 */

const writer = `/* aether-module: {"id":"wasm-writer","name":"Wasm writer","runtime":"wasm","wasm":{"entry":"run","memoryPages":4},"capabilities":{"fsWrite":["/notes/**"],"fsRead":["/notes/**"]}} */
export const wasm = "AGFzbQEAAAABDQJgBH9/f38Bf2AAAX8CHwIDZW52Bm1lbW9yeQIBAQQDZW52CGZzX3dyaXRlAAADAgEBBwcBA3J1bgABCg8BDQBBAEETQcAAQRAQAAsLLwIAQQALEy9ub3Rlcy9mcm9tLXdhc20ubWQAQcAACxB3cml0dGVuIGJ5IHdhc20K";
`;

const spinner = `/* aether-module: {"id":"wasm-spinner","name":"Wasm spinner","runtime":"wasm","wasm":{"entry":"run","memoryPages":1},"capabilities":{}} */
export const wasm = "AGFzbQEAAAABBQFgAAF/AhABA2VudgZtZW1vcnkCAQEEAwIBAAcHAQNydW4AAAoLAQkAA0AMAAtBAAs=";
`;

test("a wasm module writes through the host ABI, within its grant", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/wrote |wasm/i] });
  await gotoApp(page);
  await page.evaluate((source) => {
    window.aether?.kernel.fs.write("/system/modules/wasm-writer.js", source, { createParents: true });
  }, writer);
  await reloadApp(page);

  await runIntent(page, "open wasm writer");
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.fs.exists("/notes/from-wasm.md") ?? false), {
      timeout: 10_000,
    })
    .toBe(true);
  expect(await page.evaluate(() => window.aether?.kernel.fs.read("/notes/from-wasm.md"))).toBe("written by wasm\n");
  assertNoErrors();
});

test("a wasm module that never returns is killed by the watchdog", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/unresponsive|infinite loop|did not start/] });
  await gotoApp(page);
  await page.evaluate((source) => {
    window.aether?.kernel.fs.write("/system/modules/wasm-spinner.js", source, { createParents: true });
  }, spinner);
  await reloadApp(page);

  await runIntent(page, "open wasm spinner");
  await expect(page.locator(".surface-error")).toContainText(/did not start in time|unresponsive/, {
    timeout: 15_000,
  });
  // The workspace is still alive and answering.
  await expect(page.locator(".masthead")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".intent-input")).toBeFocused();
  assertNoErrors();
});
