import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, openModule } from "./helpers";

test("a live pipe carries Lab output to the terminal in real time", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await openModule(page, 4, "terminal");
  await openModule(page, 6, "lab");
  await expect(page.locator(".lab-app")).toBeVisible();

  await page.keyboard.press("Alt+p");
  const dialog = page.locator(".pipeboard-dialog");
  await expect(dialog).toBeVisible();

  await page
    .locator(".pipe-port[data-direction='out']")
    .filter({ hasText: "Lab channel" })
    .click();
  await page
    .locator(".pipe-port[data-direction='in']")
    .filter({ hasText: "Print stream" })
    .click();
  await expect(page.locator(".pipe-link")).toHaveCount(1);
  await expect(page.locator(".pipe-link")).toContainText("Print stream");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  const payload = `E2E-LAB-${Date.now()}`;
  await page.locator(".lab-input").fill(payload);
  await page.locator(".lab-actions .btn--primary").click();

  await page.keyboard.press("Alt+4");
  await expect(page.locator(".terminal-output")).toContainText(payload);

  await page.keyboard.press("Control+w");
  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipe-link")).toHaveCount(0);
  await page.keyboard.press("Escape");
  assertNoErrors();
});

test("operators rewrite what crosses the link", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await openModule(page, 4, "terminal");
  await openModule(page, 6, "lab");

  await page.keyboard.press("Alt+p");
  const dialog = page.locator(".pipeboard-dialog");
  await expect(dialog).toBeVisible();
  await page.locator(".pipe-port[data-direction='out']").filter({ hasText: "Lab channel" }).click();
  await page.locator(".pipe-port[data-direction='in']").filter({ hasText: "Print stream" }).click();
  await expect(page.locator(".pipe-link")).toHaveCount(1);

  // An invalid chain is refused whole and the field goes back to what it was.
  const ops = page.locator('[data-role="pipe-ops"]');
  await ops.fill("first:0 | nope");
  await ops.blur();
  await expect(page.locator(".toast-message").filter({ hasText: "Operators refused" })).toBeVisible();
  await expect(ops).toHaveValue("");

  await ops.fill("upper | head:6");
  await ops.blur();
  await expect(page.locator(".toast-message").filter({ hasText: "Operators: upper | head:6" })).toBeVisible();
  await page.keyboard.press("Escape");

  const payload = `lower-${Date.now()}`;
  await page.locator(".lab-input").fill(payload);
  await page.locator(".lab-actions .btn--primary").click();

  await page.keyboard.press("Alt+4");
  await expect(page.locator(".terminal-output")).toContainText(payload.toUpperCase().slice(0, 6));
  await expect(page.locator(".terminal-output")).not.toContainText(payload);
  assertNoErrors();
});

test("a filter that matches nothing sends nothing", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await openModule(page, 4, "terminal");
  await openModule(page, 6, "lab");

  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipeboard-dialog")).toBeVisible();
  await page.locator(".pipe-port[data-direction='out']").filter({ hasText: "Lab channel" }).click();
  await page.locator(".pipe-port[data-direction='in']").filter({ hasText: "Print stream" }).click();
  const ops = page.locator('[data-role="pipe-ops"]');
  await ops.fill("grep:never-matches");
  await ops.blur();
  await expect(page.locator(".toast-message").filter({ hasText: "Operators: grep:never-matches" })).toBeVisible();
  await page.keyboard.press("Escape");

  const payload = `DROPPED-${Date.now()}`;
  await page.locator(".lab-input").fill(payload);
  await page.locator(".lab-actions .btn--primary").click();

  await page.keyboard.press("Alt+4");
  await expect(page.locator(".terminal-output")).not.toContainText(payload);

  // The link records the drop instead of pretending it delivered an empty value.
  await page.keyboard.press("Alt+p");
  await expect(page.locator(".pipe-link")).toContainText("— filtered —");
  await page.keyboard.press("Escape");
  assertNoErrors();
});
