import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto("http://127.0.0.1:4173/");
await page.waitForFunction(() => Boolean(window.aether?.shell));
const size = await page.evaluate(() => {
  const body = "# Big\n\n" + "- [ ] lorem ipsum\n".repeat(100000);
  window.aether.kernel.fs.write("/notes/Big.md", body, { createParents: true });
  return body.length;
});
await page.keyboard.press("Alt+1");
await page.waitForTimeout(400);
await page.evaluate(() => window.aether.kernel.launch("notes", { path: "/notes/Big.md" }));
await page.waitForTimeout(600);
const typed = await page.evaluate(async () => {
  const el = document.querySelector(".notes-textarea");
  el.focus();
  for (const ch of " typing") {
    el.setRangeText(ch, el.selectionStart, el.selectionEnd, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(r));
  }
  return { taLen: el.value.length, taTail: el.value.slice(-30) };
});
console.log("typed", JSON.stringify(typed));
await page.waitForTimeout(2500);
const state = await page.evaluate(() => {
  const content = window.aether.kernel.fs.read("/notes/Big.md");
  return { fsLen: content.length, tail: content.slice(-30), ends: content.endsWith(" typing") };
});
console.log("state", JSON.stringify(state), "docSize", size);
await browser.close();
