import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

/**
 * The two modules that used to be demos: Monitor counts and reports, Lab has a
 * bench that runs the real operator parser.
 */

test("monitor counts channels, pauses the stream and exports a report", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  // Force the download fallback: in a real browser the report opens a save
  // dialog, which a headless tab cannot answer.
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
  });
  await gotoApp(page);
  await openModule(page, 3, "monitor");

  // Any interaction produces bus events; the tally must show them.
  await openModule(page, 1, "notes");
  await openModule(page, 3, "monitor");
  await expect(page.locator(".monitor-channels .channel-row").first()).toBeVisible();
  const firstCount = await page.locator(".monitor-channels .channel-row").count();
  expect(firstCount).toBeGreaterThan(0);

  await page.locator('[data-role="monitor-pause"]').click();
  await expect(page.locator(".toast-message").filter({ hasText: "Event stream paused" })).toBeVisible();
  await expect(page.locator('[data-role="monitor-pause"]')).toHaveAttribute("data-state", "on");

  const downloadPromise = page.waitForEvent("download");
  await page.locator('[data-role="monitor-export"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^aether-report-\d+\.json$/);
  assertNoErrors();
});

test("lab bench runs the same operator chain the pipeboard runs", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await openModule(page, 6, "lab");

  const ops = page.locator('[data-role="pad-ops"]');
  const out = page.locator('[data-role="pad-out"]');

  await ops.fill("grep:todo | upper");
  await expect(out).toContainText("TODO");
  await expect(out).not.toContainText("DONE");

  await ops.fill("first:0");
  await expect(out).toContainText("first needs a positive line count");

  await ops.fill("grep:no-such-line");
  await expect(out).toContainText("nothing would reach the target");

  await ops.fill("last:1 | lower");
  await expect(out).toHaveText(/todo: review/);
  assertNoErrors();
});
