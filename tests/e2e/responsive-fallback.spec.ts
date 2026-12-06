import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, selectTail } from "./helpers";

test.describe("responsive shell", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("fits a phone without horizontal overflow", async ({ page }) => {
    const assertNoErrors = errorGuard(page);
    await gotoApp(page);

    const fits = async (): Promise<number> =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );

    expect(await fits()).toBeLessThanOrEqual(1);
    const noteWidth = await page.locator(".notes-textarea").evaluate((el) => el.clientWidth);
    expect(noteWidth).toBeGreaterThan(240);

    await page.keyboard.press("Alt+2");
    await expect(page.locator(".files-app")).toBeVisible();
    const filesWidth = await page.locator(".files-main").evaluate((el) => el.clientWidth);
    expect(filesWidth).toBeGreaterThan(240);
    expect(await fits()).toBeLessThanOrEqual(1);
    assertNoErrors();
  });
});

test.describe("platform fallbacks", () => {
  test("dialogs and clipboard still work without showModal or async clipboard", async ({
    page,
  }) => {
    const assertNoErrors = errorGuard(page);
    await page.addInitScript(() => {
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
        value: undefined,
        configurable: true,
        writable: true,
      });
    });
    await gotoApp(page);

    await page.keyboard.press("Alt+p");
    const dialog = page.locator(".pipeboard-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-fallback", "open");
    await expect(page.locator(".dialog-backdrop")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".dialog-backdrop")).toHaveCount(0);

    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      document.execCommand = () => true;
    });
    await selectTail(page, 8);
    await page.locator(".halo-action").filter({ hasText: "Copy" }).click();
    await expect(page.locator(".toast-message").last()).toContainText("Copied selection");
    assertNoErrors();
  });
});
