import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes("aether-os")) ?? ctx.pages()[0];
await page.waitForFunction(() => Boolean(window.aether?.shell), undefined, { timeout: 40000 });
await page.waitForTimeout(800);
const cdp = await ctx.newCDPSession(page);
const mode = process.argv[2];

if (mode === "reset") {
  const out = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    return { unregistered: regs.length, caches: keys };
  });
  await page.evaluate(() => localStorage.setItem("aether.firstRun.v1", "1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.aether?.shell), undefined, { timeout: 40000 });
  await page.waitForTimeout(1200);
  console.log("reset:", JSON.stringify(out), "| ora:", await page.evaluate(() => document.querySelector('meta[name=viewport]').content));
} else if (mode === "layout") {
  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    return {
      viewport: [innerWidth, innerHeight],
      stand: matchMedia("(display-mode: standalone)").matches,
      masthead: r(".masthead"), layer: r(".layer-head"), notes: r(".notes-head"),
      dock: r(".instruments"), console: r(".console"), bar: r(".intent-bar"),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    };
  });
  console.log(JSON.stringify(m));
} else if (mode === "inspect") {
  const m = await page.evaluate(() => {
    const pick = (el) => { if (!el) return null; const c = getComputedStyle(el); const b = el.getBoundingClientRect(); return { tag: el.className || el.tagName, h: Math.round(b.height), y: Math.round(b.y), display: c.display, height: c.height, minHeight: c.minHeight, padding: c.padding, flex: c.flex, grow: c.flexGrow, align: c.alignItems }; };
    const console_ = document.querySelector(".console");
    const aether = document.querySelector(".aether");
    const parent = console_?.parentElement;
    return { aetherRows: getComputedStyle(aether).gridTemplateRows, aetherH: Math.round(aether.getBoundingClientRect().height), parent: pick(parent), console: pick(console_), child: pick(console_?.firstElementChild), bar: pick(document.querySelector(".intent-bar")) };
  });
  console.log(JSON.stringify(m, null, 1));
} else if (mode === "rules") {
  const m = await page.evaluate(() => {
    const el = document.querySelector(".console");
    const hits = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      const walk = (list, ctx) => {
        for (const r of list) {
          if (r.cssRules && !r.selectorText) { walk(r.cssRules, r.conditionText ?? r.media?.mediaText ?? ctx); continue; }
          if (!r.selectorText) continue;
          let matches = false; try { matches = el.matches(r.selectorText); } catch { continue; }
          if (matches && /height|max-height|min-height|align-self/.test(r.style.cssText)) hits.push({ sel: r.selectorText, css: r.style.cssText.slice(0, 90), media: ctx });
        }
      };
      walk(rules, "");
    }
    return { computed: getComputedStyle(el).height, alignSelf: getComputedStyle(el).alignSelf, hits };
  });
  console.log(JSON.stringify(m, null, 1));
} else if (mode === "tree") {
  const m = await page.evaluate(() => {
    const a = document.querySelector(".aether");
    const kids = [...a.children].map((c) => ({ cls: c.className || c.tagName, y: Math.round(c.getBoundingClientRect().y), h: Math.round(c.getBoundingClientRect().height), display: getComputedStyle(c).display }));
    const bar = document.querySelector(".intent-bar");
    return { kids, barParent: bar?.parentElement?.className, barParentParent: bar?.parentElement?.parentElement?.className, consoleKids: [...(document.querySelector(".console")?.children ?? [])].map((c) => c.className || c.tagName) };
  });
  console.log(JSON.stringify(m, null, 1));
} else if (mode === "shrink") {
  for (const h of [786, 500, 380]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 412, height: h, deviceScaleFactor: 2.625, mobile: true });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const b = document.querySelector(".intent-bar").getBoundingClientRect();
      const c = document.querySelector(".console").getBoundingClientRect();
      const d = document.querySelector(".instruments").getBoundingClientRect();
      return { vh: innerHeight, barBottom: Math.round(b.bottom), consoleBottom: Math.round(c.bottom), dockTop: Math.round(d.top), dockBottom: Math.round(d.bottom), overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight };
    });
    console.log(JSON.stringify(m));
  }
  await cdp.send("Emulation.clearDeviceMetricsOverride");
} else if (mode === "install") {
  const man = await cdp.send("Page.getAppManifest");
  const errs = await cdp.send("Page.getInstallabilityErrors").catch((e) => ({ error: String(e).slice(0, 120) }));
  console.log("manifest:", man.url, "| errori:", JSON.stringify(man.errors?.map((e) => e.message) ?? []));
  console.log("installabilità:", JSON.stringify(errs));
  const shot = await cdp.send("Page.captureScreenshot", { format: "png" }).catch(() => null);
  if (shot) (await import("node:fs")).writeFileSync("/tmp/and-shot.png", Buffer.from(shot.data, "base64"));
} else if (mode === "tap-bar") {
  const box = await page.evaluate(() => { const b = document.querySelector(".intent-bar input, .intent-bar textarea")?.getBoundingClientRect(); return b ? { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), cssY: Math.round(b.y), cssH: Math.round(b.height) } : null; });
  console.log("barra:", JSON.stringify(box));
} else if (mode === "touch") {
  const box = await page.evaluate(() => { const b = document.querySelector(".intent-bar input, .intent-bar textarea")?.getBoundingClientRect(); return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; });
  if (!box) { console.log("nessun input"); } else {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    console.log("tocco a", JSON.stringify(box));
  }
} else if (mode === "keyboard") {
  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    return { viewport: [innerWidth, innerHeight], vvHeight: Math.round(visualViewport.height), vvOffset: Math.round(visualViewport.offsetTop), active: document.activeElement?.className, bar: r(".intent-bar"), console: r(".console"), masthead: r(".masthead") };
  });
  console.log(JSON.stringify(m));
}
await browser.close();
