import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * A preset is a room you move into, so the dialog has to show the floor plan
 * before it writes anything: the exact paths, which of them already exist, and
 * what the preset assumes about the machine.
 */
test("the picker lists four categories and reviews what it writes", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "preset");
  const dialog = page.locator(".presets-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".preset-card")).toHaveCount(4);
  await expect(dialog.locator('[data-preset="red-team"]')).toContainText("Security notebook");
  await expect(dialog.locator('[data-preset="research"]')).toContainText("Research");
  await expect(dialog.locator('[data-preset="runbook"]')).toContainText("Runbook");
  await expect(dialog.locator('[data-preset="teaching"]')).toContainText("Course");

  // Nothing is written before the review is opened and the button is pressed.
  const redTeam = dialog.locator('[data-preset="red-team"]');
  await expect(redTeam.locator(".preset-paths")).toBeHidden();
  await expect(redTeam).toContainText("Reads a folder you mounted");
  await expect(redTeam).toContainText("bridge");

  await redTeam.locator(".preset-toggle").click();
  await expect(redTeam.locator(".preset-paths")).toBeVisible();
  await expect(redTeam.locator(".preset-paths")).toContainText("/ops/findings/F-001.md");
  await expect(redTeam.locator(".preset-paths")).toContainText("new file");

  await page.evaluate(() => window.aether?.kernel.fs.exists("/ops/findings/F-001.md"));
  expect(await page.evaluate(() => window.aether?.kernel.fs.exists("/ops/README.md"))).toBe(false);
  assertNoErrors();
});

test("applying a preset writes files, pins a lens and opens the entry note", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "preset red-team");
  const dialog = page.locator(".presets-dialog");
  await expect(dialog).toBeVisible();
  // `preset <id>` opens the picker already expanded on that card.
  const redTeam = dialog.locator('[data-preset="red-team"]');
  await expect(redTeam.locator(".preset-paths")).toBeVisible();

  await redTeam.locator('[data-role="preset-apply"]').click();
  await expect(page.locator(".toast-message")).toContainText("files");
  await expect(page.locator(".toast-message")).toContainText("lenses");

  // The entry note is opened, and its content is real content.
  await expect(page.locator(".notes-textarea")).toHaveValue(/Engagement notebook/);

  // The lens is workspace state: it shows up in the dock with no module opened.
  const dock = page.locator('[data-role="instruments"]');
  await expect(dock).toBeVisible();
  await expect(dock.locator(".inst-name").filter({ hasText: "Triage" })).toBeVisible();
  const triage = dock.locator(".inst-query").filter({ hasText: "tag:finding state:open" });
  await expect(triage).toHaveCount(1);

  // The rule that speaks when a finding is opened exists, disabled never — and
  // it is listed with the rest of the workspace rules.
  expect(
    await page.evaluate(() =>
      window.aether?.kernel.rules.list().some((rule) => rule.name === "Finding opened"),
    ),
  ).toBe(true);

  // Everything survives a reload; presets are content, so they persist like it.
  await reloadApp(page);
  expect(await page.evaluate(() => window.aether?.kernel.fs.exists("/ops/findings/F-001.md"))).toBe(
    true,
  );
  await expect(
    page.locator('[data-role="instruments"] .inst-query').filter({ hasText: "tag:finding state:open" }),
  ).toHaveCount(1);
  assertNoErrors();
});

test("a second apply keeps your files and says nothing was overwritten", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await runIntent(page, "preset research");
  await page.locator('[data-preset="research"] [data-role="preset-apply"]').click();
  await expect(page.locator(".toast-message")).toContainText("files");

  // Write something of your own into the preset's tree, then re-apply.
  await page.evaluate(() => {
    window.aether?.kernel.fs.write("/research/draft/Chapter 1.md", "# Mine\n\nHand written.\n", {
      createParents: true,
    });
  });

  await runIntent(page, "preset research");
  const card = page.locator('.presets-dialog [data-preset="research"]');
  await card.locator(".preset-toggle").click();
  await expect(card.locator(".preset-paths")).toContainText("already here");
  await expect(card.locator(".preset-paths")).toContainText(
    "Files that already exist are kept, never replaced.",
  );
  await card.locator('[data-role="preset-apply"]').click();
  await expect(page.locator(".toast-message").last()).toContainText("already here");

  expect(
    await page.evaluate(() => window.aether?.kernel.fs.read("/research/draft/Chapter 1.md")),
  ).toContain("Hand written.");
  assertNoErrors();
});

test("the first screen offers the categories, without a tour", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.aether?.shell));

  const dialog = page.locator(".first-run-dialog");
  await expect(dialog).toBeVisible();
  // The two original doors are still there, and the third is the categories.
  await expect(dialog.locator('[data-role="first-run-mount"]')).toBeVisible();
  await expect(dialog.locator('[data-role="first-run-sample"]')).toBeVisible();
  const presets = dialog.locator('[data-role="first-run-preset"]');
  await expect(presets).toHaveCount(4);
  await expect(dialog).toContainText("built for");

  await dialog.locator('[data-role="first-run-preset"][data-preset="teaching"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".notes-textarea")).toHaveValue(/Course workspace/);
  expect(await page.evaluate(() => window.aether?.kernel.fs.exists("/course/exercises/Ex1 - one write path.md"))).toBe(
    true,
  );
  assertNoErrors();
});
