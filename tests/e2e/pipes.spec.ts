import { expect, test } from "@playwright/test";
import { errorGuard, openModule } from "./helpers";

test("a live pipe carries Lab output to the terminal in real time", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await page.goto("/");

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
