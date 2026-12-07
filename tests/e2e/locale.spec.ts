import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

test("switching to Italian reloads and translates the shell", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  await page.locator(".segment").filter({ hasText: "Italiano" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "Moduli");
  await expect(page.locator(".intent-input")).toHaveAttribute(
    "placeholder",
    /apri note, tema chiaro/i,
  );
  await expect(page.locator(".session-label").first()).toHaveText("Moduli");

  // The choice survives a reload and the localised intent still works.
  await reloadApp(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await runIntent(page, "apri files");
  await expect(page.locator(".files-app")).toBeVisible();
  assertNoErrors();
});

test("the language choice is stored and can go back to English", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");
  await page.locator(".segment").filter({ hasText: "Italiano" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "it");

  await runIntent(page, "apri impostazioni");
  await expect(page.locator(".settings-app")).toBeVisible();
  await page.locator(".segment").filter({ hasText: "English" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "Modules");
  assertNoErrors();
});

test("a second language is complete, not partial", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  await page.locator(".segment").filter({ hasText: "Español" }).click();

  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  // Chrome, a surface label and the console line: three different modules.
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "Módulos");
  await expect(page.locator(".intent-input")).toHaveAttribute(
    "placeholder",
    /abrir notas, tema claro/i,
  );
  await expect(page.locator(".console-stats")).toContainText("NODOS");

  // The localised intent still resolves, because intents answer to their own
  // verbs and the bar is not the only way in.
  await reloadApp(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await runIntent(page, "open settings");
  await expect(page.locator(".settings-app")).toBeVisible();
  assertNoErrors();
});

test("a script with matras is readable, not squeezed", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await runIntent(page, "open settings");

  await page.locator(".segment").filter({ hasText: "हिन्दी" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page.locator(".rail")).toHaveAttribute("aria-label", "मॉड्यूल");

  // Devanagari: the micro label keeps its line box and drops the Latin uppercase
  // treatment, which has no meaning in a caseless script.
  const label = await page.locator(".micro").first().evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      lineHeight: Number.parseFloat(style.lineHeight),
      fontSize: Number.parseFloat(style.fontSize),
      transform: style.textTransform,
    };
  });
  expect(label.lineHeight).toBeGreaterThan(label.fontSize * 1.3);
  expect(label.transform).toBe("none");
  assertNoErrors();
});
