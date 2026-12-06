import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

/**
 * The editor has to behave like an editor: coloured without breaking the caret,
 * findable, and usable on a document that is not a toy.
 */

test("highlights markdown without changing the text or the caret", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 1, "notes");

  const textarea = page.locator(".notes-textarea");
  // The note that boots with the workspace must be in place before the test
  // types: filling during a load would be overwritten by the load itself.
  await expect(textarea).not.toHaveValue("");
  await textarea.fill("# Title\n\n- [ ] a task\n**bold** and `code`\n> quote");

  const overlay = page.locator('[data-role="notes-highlight"]');
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".hl-heading")).toHaveText("# Title");
  await expect(overlay.locator(".hl-task")).toHaveText("- [ ] a task");
  await expect(overlay.locator(".hl-strong")).toHaveText("bold");
  await expect(overlay.locator(".hl-code")).toHaveText("code");

  // The value is untouched: the overlay is decoration, not a second editor.
  await expect(textarea).toHaveValue("# Title\n\n- [ ] a task\n**bold** and `code`\n> quote");

  // Typing at the end keeps the caret where the user put it. `insertText` is
  // atomic, so this asserts the caret's behaviour rather than keyboard timing.
  await textarea.click();
  await textarea.press("Control+End");
  await page.keyboard.insertText("\nend");
  await expect(textarea).toHaveValue(/# Title[\s\S]*end$/);
  // The caret must be at the end of what was typed. Value and caret are read in
  // one evaluate so the assertion sees a single, consistent snapshot rather than
  // two reads that a repaint can slip between.
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLTextAreaElement>(".notes-textarea");
        if (!el) return "missing";
        return el.value.endsWith("end") && el.selectionEnd === el.value.length ? "ok" : `${el.value.length}:${el.selectionEnd}`;
      }),
    )
    .toBe("ok");
  assertNoErrors();
});

test("finds text in the note and jumps between matches", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 1, "notes");
  const textarea = page.locator(".notes-textarea");
  await expect(textarea).not.toHaveValue("");
  await textarea.fill("alpha\nbeta todo\ngamma todo\ndelta");

  await page.keyboard.press("Control+f");
  const find = page.locator('[data-role="notes-find"]');
  await expect(find).toBeVisible();
  await find.fill("todo");
  await expect(page.locator(".notes-find-count")).toHaveText("1/2");

  await page.locator('[data-role="notes-find-next"]').click();
  await expect(page.locator(".notes-find-count")).toHaveText("2/2");
  const selection = await page.evaluate(() => {
    const el = document.querySelector<HTMLTextAreaElement>(".notes-textarea");
    return el ? el.value.slice(el.selectionStart, el.selectionEnd) : "";
  });
  expect(selection).toBe("todo");

  await page.keyboard.press("Escape");
  await expect(find).toBeHidden();
  assertNoErrors();
});

test("a two-megabyte note opens, types and saves without freezing", async ({ page, browserName }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const path = "/notes/Big.md";
  const size = await page.evaluate((target) => {
    const line = "- [ ] lorem ipsum dolor sit amet, consectetur adipiscing elit\n";
    const body = `# Big\n\n${line.repeat(34_000)}`;
    window.aether?.kernel.fs.write(target, body, { createParents: true });
    return body.length;
  }, path);
  expect(size).toBeGreaterThan(1_900_000);

  await openModule(page, 1, "notes");
  await page.evaluate((target) => window.aether?.kernel.launch("notes", { path: target }), path);
  await expect(page.locator(".notes-textarea")).toHaveValue(/^# Big/);

  // Highlighting bows out on a document this size, and says so.
  await expect(page.locator('[data-role="notes-bigfile"]')).toBeVisible();
  await expect(page.locator(".notes-textarea")).toHaveClass(/notes-textarea--plain/);

  const timings = await page.evaluate(async () => {
    const el = document.querySelector<HTMLTextAreaElement>(".notes-textarea");
    if (!el) throw new Error("no editor");
    el.focus();
    const before = el.value.length;
    const samples: number[] = [];
    for (const character of " typing") {
      const started = performance.now();
      el.setRangeText(character, el.selectionStart, el.selectionEnd, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      samples.push(performance.now() - started);
    }
    return { samples, grew: el.value.length - before };
  });

  const worst = Math.max(...timings.samples);
  console.log("big note keystroke worst:", worst.toFixed(1), "ms");
  // The textarea holds a window of the document, so it may not grow by exactly
  // seven characters when the window slides — the document must, and the save
  // assertion below proves it did.
  expect(timings.grew).toBeGreaterThan(0);
  // Two megabytes in a textarea cost ~390ms per keystroke; windowed editing
  // brings that to one or two frames on Chromium and a few more on the slower
  // headless engines. The point is that it is frames, not hundreds of
  // milliseconds.
  expect(worst).toBeLessThan(browserName === "chromium" ? 60 : 150);

  // And it saves: the document grew by exactly the characters typed, wherever
  // the caret happened to be.
  await expect
    .poll(
      async () =>
        page.evaluate(
          ({ target, before }) => {
            const content = window.aether?.kernel.fs.read(target) ?? "";
            return content.includes(" typing") && content.length === before + 7;
          },
          { target: path, before: size },
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
  assertNoErrors();
});
