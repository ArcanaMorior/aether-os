import { expect, test } from "@playwright/test";

/**
 * Installable + offline. The rest of the suite blocks service workers so no
 * spec inherits a cache; these tests opt back in per context.
 */

/**
 * The manifest is ours, so every icon must stay inside our own static tree.
 * Paths are **relative** on purpose: the app is served from the domain root in
 * development and from `/<repo>/` on a project site, and a static manifest cannot
 * know the base. Relative URLs resolve against the manifest's own URL, so the
 * same file installs correctly in both.
 */
import { MODULE_COUNT, gotoApp, reloadApp } from "./helpers";

const ALLOWED_ASSET = /^icons\/[\w.-]+\.(png|svg)$/;

function staticAssetPath(candidate: string): string {
  if (!ALLOWED_ASSET.test(candidate)) throw new Error(`unexpected asset path: ${candidate}`);
  return candidate;
}

test("serves a manifest a browser can install", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  const manifest = (await response.json()) as {
    name: string;
    start_url: string;
    display: string;
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts?: Array<{ url: string }>;
  };

  expect(manifest.name).toContain("AETHER");
  expect(manifest.display).toBe("standalone");
  // Relative, and no leading slash: that is what makes it work under /<repo>/.
  expect(manifest.start_url).toBe(".");
  expect((manifest as { scope?: string }).scope).toBe(".");
  expect(manifest.icons.some((icon) => icon.sizes === "512x512")).toBe(true);
  expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  for (const shortcut of manifest.shortcuts ?? []) {
    expect(shortcut.url.startsWith(".")).toBe(true);
  }
  for (const icon of manifest.icons) {
    const iconResponse = await request.get(staticAssetPath(icon.src));
    expect(iconResponse.status(), icon.src).toBe(200);
  }
});

test("boots from cache when the network is gone", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: "allow", baseURL });
  const page = await context.newPage();
  await gotoApp(page);
  await expect(page.locator(".masthead")).toBeVisible();

  // The worker must be controlling the page before anything can be cached.
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, {
    timeout: 20_000,
  });
  // One controlled navigation so the hashed assets land in the cache.
  await reloadApp(page);
  await expect(page.locator(".masthead")).toBeVisible();

  await context.setOffline(true);
  await reloadApp(page);
  await expect(page.locator(".masthead")).toBeVisible();
  await expect(page.locator(".notes-textarea")).toBeVisible();
  // Offline does not mean degraded: the kernel booted from persisted state.
  await expect(page.locator(".rail-item")).toHaveCount(MODULE_COUNT);

  await context.setOffline(false);
  await context.close();
});

test("a manifest shortcut runs its intent on start", async ({ page }) => {
  await page.goto("/?intent=open%20files");
  await expect(page.locator('.stage-layer[data-app="files"]')).toHaveAttribute(
    "data-state",
    "active",
  );
});
