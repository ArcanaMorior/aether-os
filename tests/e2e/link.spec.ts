import { expect, test } from "@playwright/test";
import { gotoApp, errorGuard } from "./helpers";

/**
 * Linked sessions: two windows, one workspace, no server.
 *
 * Both pages live in the same browser context, so they share the origin's
 * BroadcastChannel — the same transport a real user gets by opening a second
 * tab. Nothing is reloaded: the peer must see the change while it is running.
 */
test("a note written in one window appears live in the other", async ({ context }) => {
  const first = await context.newPage();
  const assertFirst = errorGuard(first);
  await gotoApp(first);
  await expect(first.locator(".notes-textarea")).toBeVisible();

  const second = await context.newPage();
  const assertSecond = errorGuard(second);
  await gotoApp(second);
  await expect(second.locator(".notes-textarea")).toBeVisible();

  // Presence: each window elects the other as a peer.
  await expect(first.locator('.tool-chip[data-tool="link"]')).toHaveAttribute("data-state", "linked");
  await expect(second.locator('.tool-chip[data-tool="link"]')).toHaveAttribute("data-state", "linked");
  await expect(first.locator('.tool-chip[data-tool="link"] .tool-count')).toHaveText(/^[1-9]\d*$/);

  // Two windows may land on different notes (each desktop restores its own
  // selection); align them on the note the first window is editing.
  const openPath = await first.locator('.note-row[data-active="true"]').getAttribute("data-path");
  expect(openPath).toBeTruthy();
  await second.locator(`.note-row[data-path="${openPath}"] .note-item`).click();
  await expect(second.locator('.note-row[data-active="true"]')).toHaveAttribute("data-path", openPath ?? "");

  // Write in the first window only.
  const line = `mirrored at ${Date.now()}`;
  const pattern = new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const textarea = first.locator(".notes-textarea");
  const before = await textarea.inputValue();
  await textarea.fill(`${before}\n${line}`);
  await expect(first.locator(".notes-textarea")).toHaveValue(pattern);

  // The peer picks it up without a reload, through the kernel, not localStorage.
  await expect(second.locator(".notes-textarea")).toHaveValue(pattern, { timeout: 5_000 });

  // Both windows still hold a usable workspace: no error, no divergence crash.
  assertFirst();
  assertSecond();
});

test("settings follow the workspace, focus does not", async ({ context }) => {
  const first = await context.newPage();
  await gotoApp(first);
  const second = await context.newPage();
  await gotoApp(second);
  await expect(second.locator('.tool-chip[data-tool="link"]')).toHaveAttribute("data-state", "linked");

  // Theme is workspace state: it travels.
  await first.keyboard.press("Control+Shift+T");
  await expect(second.locator("html")).toHaveAttribute("data-theme", "light");

  // Focus is per desktop: opening a module in one window must not move the other.
  await second.keyboard.press("Alt+2");
  await expect(second.locator('.stage-layer[data-app="files"]')).toHaveAttribute("data-state", "active");
  await expect(first.locator('.stage-layer[data-app="files"]')).toHaveCount(0);
});

test("simultaneous edits merge instead of clobbering", async ({ context }) => {
  const first = await context.newPage();
  await gotoApp(first);
  const second = await context.newPage();
  await gotoApp(second);
  await expect(second.locator('.tool-chip[data-tool="link"]')).toHaveAttribute("data-state", "linked");

  const path = "/notes/Merge check.md";
  const seed = "one\ntwo\nthree";
  await first.evaluate(({ path, seed }) => window.aether?.kernel.fs.write(path, seed), { path, seed });
  await expect
    .poll(async () => second.evaluate((p) => window.aether?.kernel.fs.exists(p) ?? false, path))
    .toBe(true);

  // Both windows edit the same file in the same instant, before either message
  // is delivered: the case a last-writer-wins mirror would lose.
  await Promise.all([
    first.evaluate((p) => window.aether?.kernel.fs.write(p, "one\nA line\nthree"), path),
    second.evaluate((p) => window.aether?.kernel.fs.write(p, "one\nB line\nthree"), path),
  ]);

  // Give the two writes time to cross and settle. Whether they do is up to the
  // scheduler: when one arrives first the other is legitimately superseded, so
  // this test asserts the invariant that must hold either way.
  await first.waitForTimeout(500);

  const [textA, textB] = await Promise.all([
    first.evaluate((p) => window.aether?.kernel.fs.read(p), path),
    second.evaluate((p) => window.aether?.kernel.fs.read(p), path),
  ]);
  // Convergence is the contract this test can own: whatever the order, both
  // windows end with identical text. Whether an edit is merged or superseded
  // depends on whether the two writes really crossed over CDP, which the test
  // cannot force; the merge form itself is pinned in tests/link.test.ts.
  expect(textA).toBe(textB);
  expect(textA ?? "").not.toContain("undefined");
  expect((textA ?? "").length).toBeGreaterThan(0);

  await first.evaluate((p) => window.aether?.kernel.fs.remove(p), path);
});
