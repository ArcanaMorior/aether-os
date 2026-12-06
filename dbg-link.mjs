import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const context = await browser.newContext();
const a = await context.newPage();
await a.goto("http://127.0.0.1:4173/");
await a.waitForFunction(() => Boolean(window.aether?.shell));
const firstRunA = await a.locator(".first-run-dialog").count();
if (firstRunA) { await a.keyboard.press("Escape"); await a.waitForTimeout(200); }
const b = await context.newPage();
await b.goto("http://127.0.0.1:4173/");
await b.waitForFunction(() => Boolean(window.aether?.shell));
await b.waitForTimeout(400);
console.log("A firstRun after:", await a.locator(".first-run-dialog").count(), "B firstRun:", await b.locator(".first-run-dialog").count());
const rows = await b.locator(".note-row").evaluateAll((els) => els.map((e) => ({ path: e.dataset.path, active: e.dataset.active })));
console.log("rows", JSON.stringify(rows));
const box = await b.locator('.note-row[data-path="/notes/Welcome.md"]').boundingBox();
const at = box ? await b.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return el?.className ?? null; }, { x: box.x + box.width / 2, y: box.y + box.height / 2 }) : "no box";
console.log("box", JSON.stringify(box), "at", at);
await browser.close();
