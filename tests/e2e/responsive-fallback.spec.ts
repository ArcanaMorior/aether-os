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

  /**
   * Reported from an installed PWA on Android: "everything overlapping, unusable".
   * The dock was a 320 px floating panel inside a 390 px viewport and the frame took
   * a third of the screen. These are the numbers that were wrong, measured.
   */
  test("the phone frame gives the text most of the screen", async ({ page }) => {
    const assertNoErrors = errorGuard(page);
    await gotoApp(page);
    await page.waitForTimeout(400);

    const layout = await page.evaluate(() => {
      const h = (selector: string): number => {
        const node = document.querySelector(selector);
        return node ? node.getBoundingClientRect().height : 0;
      };
      const dock = document.querySelector(".instruments");
      const dockBox = dock?.getBoundingClientRect();
      const chrome =
        h(".masthead") + h(".layer-head") + h(".notes-head") + h(".console") + h(".scrubber-host");
      return {
        chromeShare: chrome / window.innerHeight,
        editorShare: h(".notes-textarea") / window.innerHeight,
        dockWidthShare: dockBox ? dockBox.width / window.innerWidth : 0,
        dockHeight: dockBox?.height ?? 0,
        dockCollapsed: dock?.getAttribute("data-collapsed"),
      };
    });

    // A third of the screen was chrome; a quarter is the budget on a phone.
    expect(layout.chromeShare).toBeLessThan(0.3);
    expect(layout.editorShare).toBeGreaterThan(0.63);
    // The dock spans the width and starts as a bar, not as a sheet over the text.
    expect(layout.dockWidthShare).toBeGreaterThan(0.9);
    expect(layout.dockCollapsed).toBe("true");
    expect(layout.dockHeight).toBeLessThan(48);
    assertNoErrors();
  });

  test("the note title never runs under its own actions", async ({ page }) => {
    const assertNoErrors = errorGuard(page);
    await gotoApp(page);
    const overlap = await page.evaluate(() => {
      const title = document.querySelector(".notes-title")?.getBoundingClientRect();
      const actions = document.querySelector(".notes-head .icon-btn")?.getBoundingClientRect();
      if (!title || !actions) return -1;
      return title.right - actions.left;
    });
    expect(overlap).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
});

/**
 * A phone on its side: 866 × 308 CSS px. Wide enough to skip every width query, and
 * the first version left 31 px for the text. It also had a structural cause worth
 * pinning: hiding the timeline with `display: none` removed a grid item, so every
 * later child moved up a row and the intent bar landed in the 0 px timeline row.
 */
test.describe("a phone on its side", () => {
  test.use({ viewport: { width: 866, height: 308 }, isMobile: true, hasTouch: true });

  test("the intent bar keeps its row and stays reachable", async ({ page }) => {
    const assertNoErrors = errorGuard(page);
    await gotoApp(page);
    await page.waitForTimeout(400);

    const m = await page.evaluate(() => {
      const box = (selector: string): DOMRect | null =>
        document.querySelector(selector)?.getBoundingClientRect() ?? null;
      const consoleBox = box(".console");
      const barBox = box(".intent-bar");
      const dockBox = box(".instruments");
      return {
        viewportHeight: window.innerHeight,
        consoleHeight: consoleBox?.height ?? 0,
        consoleBottom: consoleBox?.bottom ?? 0,
        barBottom: barBox?.bottom ?? 0,
        barHeight: barBox?.height ?? 0,
        dockWidthShare: dockBox ? dockBox.width / window.innerWidth : 0,
        overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      };
    });

    // The console owns the last row; it is not a stray 1 px sliver.
    expect(m.consoleHeight).toBeGreaterThan(44);
    expect(Math.abs(m.consoleBottom - m.viewportHeight)).toBeLessThanOrEqual(1);
    // The bar sits inside it, with a thumb-sized height.
    expect(m.barHeight).toBeGreaterThanOrEqual(34);
    expect(m.barBottom).toBeLessThanOrEqual(m.viewportHeight + 1);
    // And the dock is a corner pill, not a band across the module.
    expect(m.dockWidthShare).toBeLessThan(0.5);
    expect(m.overflowY).toBeLessThanOrEqual(1);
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
