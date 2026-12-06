import { chromium } from "@playwright/test";
const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto("http://127.0.0.1:4173/");
await page.waitForFunction(() => Boolean(window.aether?.shell));
await page.evaluate(() => {
  const body = "# Big\n\n" + "- [ ] lorem ipsum dolor sit amet\n".repeat(34000);
  window.aether.kernel.fs.write("/notes/Big.md", body, { createParents: true });
});
await page.keyboard.press("Alt+1");
await page.waitForTimeout(500);
await page.evaluate(() => window.aether.kernel.launch("notes", { path: "/notes/Big.md" }));
await page.waitForTimeout(800);
const info = await page.evaluate(() => {
  const ta = document.querySelector(".notes-textarea");
  const badge = document.querySelector('[data-role="notes-bigfile"]');
  return {
    taLen: ta?.value.length,
    badgeHidden: badge?.hidden,
    badgeText: badge?.textContent,
    classes: ta?.className,
    fsLen: window.aether.kernel.fs.read("/notes/Big.md").length,
    active: window.aether.kernel.activeAppId,
  };
});
console.log(JSON.stringify(info));
await browser.close();
