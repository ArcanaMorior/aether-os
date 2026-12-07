import { expect, test, type Page } from "@playwright/test";
import { LOCALES } from "../../src/shared/i18n";
import { MODULE_COUNT, errorGuard, gotoApp, selectTail } from "./helpers";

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

/**
 * A real phone with display zoom on: 288 × 531 CSS px. This is where the desktop
 * assumptions fell apart one module at a time — three labelled action buttons off the
 * right edge in Files, a seven-column process row with the kill button unreachable in
 * Monitor, a 434 px header inside a 218 px pane in Digest.
 *
 * Every shipped language, not only English: "SAMPLING" is 81 px and fits, while
 * "CAMPIONAMENTO" is 111 px and does not. The first version of this test ran in
 * English and passed with the bug still in place.
 */
test.describe("a zoomed phone", () => {
  test.use({ viewport: { width: 288, height: 531 }, isMobile: true, hasTouch: true });

  const overflowOffenders = async (page: Page): Promise<string[]> =>
    page.evaluate(() => {
      // The active pane, by the class the stage actually uses. An earlier version
      // asked for ".layer", which does not exist: the loop found nothing and called
      // every module clean. A missing pane is a failure, not an empty list.
      const layer = document.querySelector('.stage-layer[data-state="active"]');
      if (!layer) return ["<no active stage layer>"];
      const limit = layer.getBoundingClientRect().right;
      const found: string[] = [];
      for (const node of layer.querySelectorAll<HTMLElement>("*")) {
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") continue;
        // Popovers and menus are positioned on purpose; the pane does not clip them.
        if (style.position === "absolute" || style.position === "fixed") continue;
        const box = node.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        if (box.right <= limit + 1) continue;
        // Inside a scroller of its own, sticking out is what scrolling is for.
        let parent: HTMLElement | null = node.parentElement;
        let scrolls = false;
        while (parent && parent !== layer) {
          const overflowX = getComputedStyle(parent).overflowX;
          if (overflowX === "auto" || overflowX === "scroll") {
            scrolls = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (scrolls) continue;
        found.push(`${String(node.className).slice(0, 24) || node.tagName}+${Math.round(box.right - limit)}`);
      }
      return found.slice(0, 6);
    });

  /**
   * A box can fit while the text inside it does not. "Impostazioni di sistema" at
   * 36 px needs ~250 px in a 180 px card, so the card clipped it mid-word — and the
   * overflow check above saw nothing wrong, because the element's box was inside the
   * pane. Deliberate truncation (ellipsis) and scroll containers are excluded;
   * everything else is text nobody can read. Found only inside the installed app,
   * where nothing else competes for attention.
   */
  const clippedText = async (page: Page): Promise<string[]> =>
    page.evaluate(() => {
      const layer = document.querySelector('.stage-layer[data-state="active"]');
      if (!layer) return ["<no active stage layer>"];
      const found: string[] = [];
      for (const node of layer.querySelectorAll<HTMLElement>("*")) {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)) continue;
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") continue;
        if (style.textOverflow === "ellipsis") continue;
        // `clientWidth` is 0 for inline elements, so every <span> would look clipped.
        // Only boxes that lay text out themselves can hide it.
        if (style.display.startsWith("inline") || style.display === "contents") continue;
        if (node.clientWidth === 0) continue;
        if (style.overflowX === "auto" || style.overflowX === "scroll") continue;
        // The element that holds the text, not its ancestors.
        const own = [...node.childNodes].some(
          (child) => child.nodeType === 3 && (child.textContent ?? "").trim(),
        );
        if (!own) continue;
        const hidden = node.scrollWidth - node.clientWidth;
        if (hidden > 2) {
          // The text itself, so a failure says which string is unreadable.
          const text = (node.textContent ?? "").trim().slice(0, 18);
          found.push(`${String(node.className).slice(0, 20)}+${hidden} «${text}»`);
        }
      }
      return found.slice(0, 6);
    });

  for (const locale of LOCALES) {
    test(`no module pushes a control off the pane (${locale.id})`, async ({ page }) => {
      const assertNoErrors = errorGuard(page);
      await page.addInitScript((tag: string) => {
        localStorage.setItem("aether.locale.v1", tag);
      }, locale.id);
      await gotoApp(page);

      for (let i = 1; i <= MODULE_COUNT; i += 1) {
        await page.keyboard.press(`Alt+${i}`);
        await page.waitForTimeout(350);
        expect(await overflowOffenders(page), `${locale.id}, module ${i}`).toEqual([]);
        expect(await clippedText(page), `${locale.id}, module ${i}, clipped text`).toEqual([]);
      }
      assertNoErrors();
    });
  }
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
