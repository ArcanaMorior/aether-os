import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const context = await browser.newContext();
const a = await context.newPage();
await a.goto("http://127.0.0.1:4173/");
await a.waitForFunction(() => Boolean(window.aether?.shell));
if (await a.locator(".first-run-dialog").count()) { await a.keyboard.press("Escape"); await a.waitForTimeout(200); }
const b = await context.newPage();
await b.goto("http://127.0.0.1:4173/");
await b.waitForFunction(() => Boolean(window.aether?.shell));
await b.waitForTimeout(500);

const sel = '.note-row[data-path="/notes/Welcome.md"] .note-item';
const info = await b.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return "missing";
  const r = el.getBoundingClientRect();
  const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, at: at?.className ?? null, inView: r.y >= 0 && r.y < innerHeight };
}, sel);
console.log("info", JSON.stringify(info));

// count re-renders of the list in 1s
const mutations = await b.evaluate(async (s) => {
  const list = document.querySelector(".notes-items");
  let n = 0;
  const obs = new MutationObserver((records) => { n += records.length; });
  obs.observe(list, { childList: true, subtree: true, attributes: true });
  await new Promise((r) => setTimeout(r, 1000));
  obs.disconnect();
  return n;
}, sel);
console.log("mutations in 1s:", mutations);
await b.locator(sel).click({ timeout: 5000 }).then(() => console.log("click ok")).catch((e) => console.log("click failed:", e.message.split("\n").slice(0, 6).join(" | ")));
await browser.close();
