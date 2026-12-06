import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

/**
 * Co-editing a note: while this window is typing, a change saved by another
 * window is merged into the editor instead of being clobbered — and a real
 * conflict is shown, not silently resolved.
 */
test("a remote edit is merged into the note being typed", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 1, "notes");
  const textarea = page.locator(".notes-textarea");
  await expect(textarea).not.toHaveValue("");

  // Load a known note and start typing locally (dirty).
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Coedit.md", "uno\ndue\ntre\n", { createParents: true });
    window.aether?.kernel.launch("notes", { path: "/notes/Coedit.md" });
  });
  await expect(textarea).toHaveValue(/uno/);
  await textarea.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("quattro locale\n");

  // Another window saves a change in a different place.
  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    const content = kernel.fs.read("/notes/Coedit.md");
    kernel.fs.write("/notes/Coedit.md", `REMOTO\n${content}`);
  });

  // Both edits survive, and the editor says what happened.
  await expect(textarea).toHaveValue(/REMOTO/);
  await expect(textarea).toHaveValue(/quattro locale/);
  await expect(page.locator(".toast-message").filter({ hasText: "Merged an edit" })).toBeVisible();
  assertNoErrors();
});

test("a real conflict is shown with a choice, not resolved silently", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 1, "notes");
  const textarea = page.locator(".notes-textarea");
  await expect(textarea).not.toHaveValue("");

  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Clash.md", "riga uno\nriga due\n", { createParents: true });
    window.aether?.kernel.launch("notes", { path: "/notes/Clash.md" });
  });
  await expect(textarea).toHaveValue(/riga due/);
  // The local edit rewrites the *same line* the remote one will rewrite.
  await page.evaluate(() => {
    const element = document.querySelector<HTMLTextAreaElement>(".notes-textarea");
    if (!element) throw new Error("no editor");
    element.value = "riga uno MIA\nriga due\n";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Clash.md", "riga uno LORO\nriga due\n");
  });

  const bar = page.locator('[data-role="notes-remote"]');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(/conflicting block/);

  // Loading their version is an explicit choice, and it happens.
  await bar.locator('[data-role="notes-load-remote"]').click();
  await expect(textarea).toHaveValue(/riga uno LORO/);
  await expect(bar).toBeHidden();
  assertNoErrors();
});
