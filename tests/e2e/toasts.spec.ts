import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

test("a burst of notifications keeps the last three and never blocks", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  await expect(page.locator(".notes-app")).toBeVisible();

  // Five synchronous notifications used to spin forever in the eviction loop.
  const visible = await page.evaluate(() => {
    const { kernel } = (window as unknown as {
      aether: { kernel: { notify(message: string): void } };
    }).aether;
    for (let index = 1; index <= 5; index += 1) {
      kernel.notify(`burst ${index}`);
    }
    return document.querySelectorAll(".toast").length;
  });

  expect(visible).toBe(3);
  await expect(page.locator(".toast-message").last()).toContainText("burst 5");
  // The page must still answer: a stuck loop would time this out.
  await expect(page.locator(".notes-textarea")).toBeVisible();
  assertNoErrors();
});
