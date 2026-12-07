import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp } from "./helpers";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Two guards for one failure that is invisible to every other check.
 *
 * `DOMParser` with `image/svg+xml` and markup that lacks `xmlns` produces an
 * element in **no namespace**: it keeps its attributes, keeps its class, has a
 * box of 0×0 and paints nothing. It is in the DOM, so a "does the button exist"
 * test passes; it is invisible, so a person reports "the button is not there".
 * That is exactly how the note delete control shipped invisible.
 */
test("every icon in the shell is a real SVG", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const broken = await page.evaluate((ns) => {
    return Array.from(document.querySelectorAll("svg"))
      .filter((svg) => svg.namespaceURI !== ns)
      .map((svg) => (svg.parentElement?.outerHTML ?? "").slice(0, 80));
  }, SVG_NS);

  expect(broken, "SVG without the SVG namespace paints nothing").toEqual([]);
  assertNoErrors();
});

test("the note delete control is visible at rest, next to the date", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);

  const del = page.locator(".note-delete").first();
  await expect(del).toBeVisible();

  const measured = await del.evaluate((button) => {
    const svg = button.querySelector("svg");
    const meta = button.parentElement?.querySelector(".note-item-meta");
    const box = button.getBoundingClientRect();
    const icon = svg?.getBoundingClientRect();
    const date = meta?.getBoundingClientRect();
    return {
      opacity: Number(getComputedStyle(button).opacity),
      iconWidth: icon?.width ?? 0,
      iconNamespace: svg?.namespaceURI ?? null,
      // Do the two boxes overlap? They share a corner, so no.
      overlapsDate:
        date !== undefined && box.left < date.right && date.left < box.right &&
        box.top < date.bottom && date.top < box.bottom,
    };
  });

  expect(measured.opacity).toBeGreaterThan(0);
  expect(measured.iconNamespace).toBe(SVG_NS);
  expect(measured.iconWidth).toBeGreaterThan(0);
  expect(measured.overlapsDate, "the date must not sit under the button").toBe(false);

  // And it still does what it says: two clicks, one note gone.
  const path = await del.getAttribute("data-path");
  await del.click();
  await expect(page.locator(".toast-message").last()).toContainText(/Click again/);
  await del.click();
  await expect(page.locator(".toast-message").last()).toContainText(/Deleted/);
  expect(await page.evaluate((p) => window.aether?.kernel.fs.exists(p as string), path)).toBe(
    false,
  );
  assertNoErrors();
});
