import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
const ctx = browser.contexts()[0];
const pages = ctx.pages().filter((p) => p.url().includes("localhost:4173"));
for (const page of pages) {
  const before = await page.evaluate(() => {
    const h = document.querySelector(".settings-heading");
    return { standalone: matchMedia("(display-mode: standalone)").matches, size: h ? getComputedStyle(h).fontSize : null, css: [...document.styleSheets].map((s) => s.href).filter(Boolean).slice(0, 2) };
  }).catch(() => null);
  if (!before) continue;
  console.log(JSON.stringify(before));
  if (!before.standalone) continue;
  const out = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    return { unregistered: regs.length, caches: keys };
  });
  console.log("pulizia:", JSON.stringify(out));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => {
    const h = document.querySelector(".settings-heading");
    return { size: h ? getComputedStyle(h).fontSize : null, vw: innerWidth };
  });
  console.log("dopo:", JSON.stringify(after));
}
await browser.close();
