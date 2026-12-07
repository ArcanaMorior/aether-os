import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

/**
 * The chips exist for one reason: the query language is the only thing between a
 * non-technical operator and this system's best feature. A chip writes the real
 * syntax into the bar, so the syntax is learned by using it.
 */
test("the blank bar offers chips that write real query syntax", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.keyboard.press("Control+k");
  const chips = page.locator('[data-role="query-chip"]');
  await expect(chips).toHaveCount(5);
  await expect(page.locator(".intent-chips")).toContainText("Open tasks");
  await expect(page.locator(".intent-chips")).toContainText("state:open");

  // A chip does not run silently: it puts the query where you can see and edit it.
  await chips.filter({ hasText: "state:open" }).click();
  const input = page.locator(".intent-input");
  await expect(input).toHaveValue("state:open");
  await expect(input).toBeFocused();
  // The seed workspace has an open task, so the query has an answer.
  await expect(page.locator(".intent-results")).toContainText("Welcome.md");

  // Chips compose into one question.
  await chips.filter({ hasText: "since:7d" }).click();
  await expect(input).toHaveValue("state:open since:7d");

  // A sentence is not a query: the chips get out of the way.
  await input.fill("theme");
  await expect(page.locator(".intent-chips")).toBeHidden();
  assertNoErrors();
});

test("a chip is reachable from the keyboard", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  await page.keyboard.press("Control+k");
  const chip = page.locator('[data-role="query-chip"]').first();
  await expect(chip).toBeVisible();
  await chip.focus();
  await expect(chip).toBeFocused();
  // Enter on the focused chip writes the query; the bar keeps the caret.
  await page.keyboard.press("Enter");
  await expect(page.locator(".intent-input")).toHaveValue("state:open");
  assertNoErrors();
});
