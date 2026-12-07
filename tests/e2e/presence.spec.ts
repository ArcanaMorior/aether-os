import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * The senses: what the workspace notices without being asked.
 *
 * Each test is a moment a person would notice — a line in a note becoming an
 * instrument, the console saying what just happened, a deleted sentence coming
 * back with its date, the desk returning, and the bar saying what this hour
 * usually means.
 */

test("a #watch line becomes an instrument, and leaves when the line goes", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Desk.md", "# Desk\n\n#watch state:open tag:oggi\n", {
      createParents: true,
    });
  });

  const dock = page.locator('[data-role="instruments"]');
  await expect(dock).toBeVisible();
  const mine = dock.locator(".inst-query").filter({ hasText: "state:open tag:oggi" });
  await expect(mine).toHaveCount(1, { timeout: 6_000 });

  // Deleting the directive removes the instrument it created: a lens nobody
  // asked for must not outlive the sentence that asked.
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Desk.md", "# Desk\n\nNothing pinned any more.\n");
  });
  // The sample workspace has its own lens, so the dock stays: this asserts that
  // *this* instrument left, which is the behaviour the sense promises.
  await expect(mine).toHaveCount(0, { timeout: 6_000 });
  assertNoErrors();
});

test("the console says what the kernel just did", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const stats = page.locator(".console-stats");
  // The senses attach a moment after the shell: write until a receipt lands,
  // which is exactly what a person doing something would produce.
  await expect(async () => {
    await page.evaluate(() => {
      const path = `/notes/Receipt ${Date.now()}.md`;
      window.aether?.kernel.fs.write(path, "# Receipt\n", { createParents: true });
    });
    await expect(stats).toContainText(/writes/, { timeout: 1_200 });
  }).toPass({ timeout: 12_000 });
  assertNoErrors();
});

test("a sentence that no longer exists is still findable, with its date", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    window.aether?.kernel.fs.write(
      "/notes/Zanzara.md",
      "# Zanzara\n\nLa frase che sparisce: mangiava le nuvole.\n",
      { createParents: true },
    );
  });
  // Let the timeline take its snapshot, then overwrite without the sentence.
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/notes/Zanzara.md", "# Zanzara\n\nRiscritto e piu corto.\n");
  });
  await page.waitForTimeout(900);

  await page.keyboard.press("Control+k");
  const input = page.locator(".intent-input");
  await input.fill("mangiava le nuvole");
  await expect(page.locator(".intent-result").filter({ hasText: "Zanzara.md" })).toBeVisible();
  await page.keyboard.press("Enter");

  const dialog = page.locator(".recall-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("mangiava le nuvole");
  await expect(dialog).toContainText("This version existed on");

  // Bringing it back writes a *new* file: recovery must never become the next loss.
  await dialog.locator('[data-role="recall-restore"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".notes-textarea")).toHaveValue(/mangiava le nuvole/);
  expect(
    await page.evaluate(() => window.aether?.kernel.fs.exists("/notes/Zanzara (recovered).md")),
  ).toBe(true);
  assertNoErrors();
});

test("the desk comes back where it was", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "open files");
  await expect(page.locator('.stage-layer[data-app="files"]')).toHaveAttribute(
    "data-state",
    "active",
  );

  await reloadApp(page);
  // The receipt is the proof that the desk — not the workspace session — did it.
  await expect(page.locator(".console-stats")).toContainText(/Back where you were/, {
    timeout: 6_000,
  });
  await expect(page.locator('.stage-layer[data-app="files"]')).toHaveAttribute(
    "data-state",
    "active",
  );
  assertNoErrors();
});

test("the caret is where you left it", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const textarea = page.locator(".notes-textarea");
  await expect(textarea).toBeVisible();
  await textarea.click();
  await page.keyboard.press("Control+Home");
  for (let i = 0; i < 12; i += 1) await page.keyboard.press("ArrowDown");
  const before = await textarea.evaluate((node) => (node as HTMLTextAreaElement).selectionStart);
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(500);

  await reloadApp(page);
  await expect(page.locator(".notes-textarea")).toBeVisible();
  const after = await page
    .locator(".notes-textarea")
    .evaluate((node) => (node as HTMLTextAreaElement).selectionStart);
  expect(after).toBe(before);
  assertNoErrors();
});

test("the bar asks what depends on a file before it goes", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.evaluate(() => {
    const kernel = window.aether?.kernel;
    if (!kernel) return;
    kernel.fs.write("/notes/Evidence.md", "# Evidence\n", { createParents: true });
    kernel.fs.write("/notes/Case.md", "# Case\n\nSee [evidence](/notes/Evidence.md).\n", {
      createParents: true,
    });
    kernel.index.rebuild();
  });

  await runIntent(page, "impact /notes/Evidence.md");
  await expect(page.locator(".toast-message").last()).toContainText(/depend on/);
  await expect(page.locator(".toast-message").last()).toContainText("/notes/Case.md");
  assertNoErrors();
});

test("the empty bar says what this hour usually means", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  // Seed a habit that happened at this hour, half an hour ago — the shape a few
  // days of real use leaves behind.
  await page.evaluate(() => {
    const hour = new Date().getHours();
    localStorage.setItem(
      "aether.habits.v1",
      JSON.stringify([
        {
          id: "appearance:theme",
          input: "theme light",
          title: "Switch theme",
          hour,
          count: 4,
          lastAt: Date.now() - 30 * 60_000,
        },
      ]),
    );
  });
  await reloadApp(page);

  await page.keyboard.press("Control+k");
  const group = page.locator(".intent-group").filter({ hasText: "Continue" });
  await expect(group).toBeVisible({ timeout: 6_000 });
  await expect(page.locator(".intent-result").first()).toContainText("Switch theme");
  await expect(page.locator(".intent-result").first()).toContainText(/around now/);

  // Running the prediction is one key: that is the whole promise.
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  assertNoErrors();
});
