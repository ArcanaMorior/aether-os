import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes("aether-os")) ?? ctx.pages()[0];
console.log("pagina:", page.url());
await page.waitForFunction(() => Boolean(window.aether?.shell), undefined, { timeout: 40000 });
await page.waitForTimeout(1000);
const mode = process.argv[2] ?? "layout";

if (mode === "layout") {
  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    const chromeH = [".masthead", ".layer-head", ".notes-head", ".console", ".scrubber-host"].reduce((n, s) => n + (r(s)?.h ?? 0), 0);
    const dock = document.querySelector(".instruments");
    return {
      viewport: [innerWidth, innerHeight], dpr: Math.round(devicePixelRatio * 100) / 100,
      ua: navigator.userAgent.replace(/^.*(Chrome\/[\d.]+).*$/, "$1"),
      firstRunOverlay: Boolean(document.querySelector(".first-run, [data-role=first-run]")),
      chromeH, chromeShare: Math.round((chromeH / innerHeight) * 100),
      masthead: r(".masthead"), layer: r(".layer-head"), notes: r(".notes-head"), console: r(".console"), bar: r(".intent-bar"),
      dock: dock ? { ...r(".instruments"), collapsed: dock.getAttribute("data-collapsed") } : null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      sw: Boolean(navigator.serviceWorker?.controller),
    };
  });
  console.log(JSON.stringify(m));
} else if (mode === "install") {
  const cdp = await ctx.newCDPSession(page);
  const man = await cdp.send("Page.getAppManifest");
  const errs = await cdp.send("Page.getInstallabilityErrors").catch((e) => ({ error: String(e).slice(0, 100) }));
  console.log("manifest ok:", Boolean(man.data), "| errori manifest:", (man.errors ?? []).length, "| installabilità:", JSON.stringify(errs.installabilityErrors ?? errs.error));
} else if (mode === "shot") {
  await page.screenshot({ path: process.argv[3] ?? "/tmp/p20-cdp.png" });
  console.log("screenshot salvato");
}
await browser.close();
