import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("http://127.0.0.1:4173/");
await page.waitForFunction(() => Boolean(window.aether?.shell));
const out = await page.evaluate(async () => {
  const big = "# Big\n\n" + "- [ ] lorem ipsum dolor sit amet\n".repeat(60000); // ~2MB
  window.aether.kernel.fs.write("/notes/Big.md", big, { createParents: true });
  window.aether.kernel.launch("notes", { path: "/notes/Big.md" });
  await new Promise((r) => setTimeout(r, 800));
  const el = document.querySelector(".notes-textarea");
  el.focus();
  const res = { len: el.value.length, raw: [], withEvent: [] };
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    el.setRangeText("x", el.selectionStart, el.selectionEnd, "end");
    res.raw.push(performance.now() - t0);
  }
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    el.setRangeText("y", el.selectionStart, el.selectionEnd, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(r));
    res.withEvent.push(performance.now() - t0);
  }
  return res;
});
console.log(JSON.stringify(out));
await browser.close();
