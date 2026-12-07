import { expect, type Page } from "@playwright/test";

/**
 * Collects console errors and uncaught exceptions for one page.
 * `ignore` drops known, expected noise (a probe against a closed port).
 */
/**
 * WebKit reports an unknown viewport key as a console *error*:
 *   Viewport argument key "interactive-widget" not recognized and ignored.
 * The key is Chromium-only — it is what keeps the intent bar above the keyboard on
 * Android — and harmless where it is unknown, so this is a note, not a defect.
 */
const IGNORED_NOISE = [/Viewport argument key "interactive-widget" not recognized/];

export function errorGuard(page: Page, options: { ignore?: RegExp[] } = {}): () => void {
  const errors: string[] = [];
  const ignore = [...IGNORED_NOISE, ...(options.ignore ?? [])];
  const keep = (text: string): boolean => !ignore.some((pattern) => pattern.test(text));
  page.on("console", (message) => {
    if (message.type() === "error" && keep(message.text())) errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    if (keep(error.message)) errors.push(`pageerror: ${error.message}`);
  });
  return () => {
    expect(errors, "browser errors").toEqual([]);
  };
}

/**
 * The shell is assembled after the locale chunk and the workspace store load,
 * so a key pressed too early goes nowhere. Wait for the kernel, not for a
 * timeout.
 */
/** Modules registered in src/apps/registry.ts, in Alt+N order. */
export const MODULE_COUNT = 7;

export async function waitForShell(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(window.aether?.shell), undefined, { timeout: 15_000 });
}

/**
 * Opens the app and waits for the shell. A key pressed during boot goes to a
 * page with no keymap yet, which is a real race in headless runs under load.
 */
export async function gotoApp(page: Page, path = "/"): Promise<void> {
  // The first-run chooser is a real modal that opens a moment after boot; every
  // spec except the onboarding one wants the workspace underneath, so it is
  // marked as seen *before* the page loads rather than dismissed afterwards.
  await page.addInitScript(() => {
    try {
      localStorage.setItem("aether.firstRun.v1", "1");
    } catch {
      // Storage unavailable: the dialog simply will not appear.
    }
  });
  await page.goto(path);
  await waitForShell(page);
}

/** Reloads and waits for the shell: a key pressed during boot goes nowhere. */
export async function reloadApp(page: Page): Promise<void> {
  await page.reload();
  await waitForShell(page);
}

export async function openModule(page: Page, index: number, app: string): Promise<void> {
  await waitForShell(page);
  await page.keyboard.press(`Alt+${index}`);
  await expect(page.locator(`.stage-layer[data-app="${app}"]`)).toHaveAttribute(
    "data-state",
    "active",
  );
}

export async function runIntent(page: Page, query: string): Promise<void> {
  await waitForShell(page);
  await page.keyboard.press("Control+k");
  const input = page.locator(".intent-input");
  await expect(input).toBeFocused();
  await input.fill(query);
  await expect(page.locator(".intent-result").first()).toBeVisible();
  await page.keyboard.press("Enter");
}

/** Appends to the open note through a real input event (autosave + history). */
export async function appendToNote(page: Page, text: string): Promise<string> {
  const textarea = page.locator(".notes-textarea");
  const current = await textarea.inputValue();
  await textarea.fill(`${current}\n${text}`);
  await page.waitForTimeout(900);
  return `${current}\n${text}`;
}

/** Selects the last N characters in the note editor. */
export async function selectTail(page: Page, count: number): Promise<void> {
  const textarea = page.locator(".notes-textarea");
  await textarea.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.down("Shift");
  for (let i = 0; i < count; i += 1) await page.keyboard.press("ArrowLeft");
  await page.keyboard.up("Shift");
  await page.waitForTimeout(450);
}
