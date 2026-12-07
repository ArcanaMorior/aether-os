import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes("localhost:4173")) ?? ctx.pages()[0];
await page.waitForFunction(() => Boolean(window.aether?.shell), undefined, { timeout: 40000 });
await page.keyboard.press("Alt+7");
await page.waitForTimeout(2500);
const m = await page.evaluate(() => {
  const stage = document.querySelector(".stage");
  const kids = stage ? [...stage.children].map((c) => { const b = c.getBoundingClientRect(); return { cls: String(c.className).slice(0, 26), x: Math.round(b.x), w: Math.round(b.width), right: Math.round(b.right) }; }) : [];
  const layer = document.querySelector(".layer");
  const b = layer?.getBoundingClientRect();
  const head = document.querySelector(".digest-head")?.getBoundingClientRect();
  const title = document.querySelector(".digest-heading")?.getBoundingClientRect();
  return { viewport: [innerWidth, innerHeight], stageKids: kids, layer: b ? { x: Math.round(b.x), w: Math.round(b.width), right: Math.round(b.right) } : null, head: head ? { w: Math.round(head.width), right: Math.round(head.right) } : null, title: title ? { w: Math.round(title.width), right: Math.round(title.right) } : null };
});
console.log(JSON.stringify(m));
await page.screenshot({ path: "/tmp/p20-digest-settled.png" });
await browser.close();
