#!/usr/bin/env node
/**
 * Regenerates docs/screenshots/*.png and docs/screenshots/demo.gif from the
 * production build. Run `npm run build` first, then `npm run docs:shots`.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { chromium } from "@playwright/test";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const outDir = join(root, "docs", "screenshots");
const PORT = 4180;
const BASE = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 1440, height: 900 };

if (!existsSync(join(root, "dist", "index.html"))) {
  console.error("dist/ is missing. Run `npm run build` first.");
  process.exit(1);
}

await mkdir(outDir, { recursive: true });

const server = spawn(
  "npm",
  ["run", "preview", "--", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
  { cwd: root, stdio: "ignore", detached: true },
);

const stopServer = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill("SIGTERM");
  }
};
process.on("exit", stopServer);

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(BASE);
      if (response.ok) return;
    } catch {
      // keep waiting
    }
    await sleep(250);
  }
  throw new Error("vite preview did not start on " + BASE);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function typeInto(page, selector, text) {
  const field = page.locator(selector);
  await field.click();
  await field.pressSequentially(text, { delay: 45 });
}

async function shot(browser, name, run, options = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
    colorScheme: options.colorScheme ?? "dark",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("aether.firstRun.v1", "1");
    } catch {
      /* storage unavailable: the dialog simply does not appear */
    }
  });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(600);
  await run(page);
  await page.waitForTimeout(250);
  const file = join(outDir, name);
  await page.screenshot({ path: file, animations: "disabled" });
  await context.close();
  return file;
}

async function makeVideo(browser) {
  const videoDir = join(tmpdir(), `aether-demo-${Date.now()}`);
  await mkdir(videoDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } },
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("aether.firstRun.v1", "1");
    } catch {
      /* storage unavailable: the dialog simply does not appear */
    }
  });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForSelector(".notes-app");
  await sleep(1200);

  await page.keyboard.press("Control+k");
  await typeInto(page, ".intent-input", "open files");
  await sleep(450);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".files-app");
  await sleep(800);

  await page.locator('.tree-item[data-path="/notes"]').click();
  await sleep(450);
  await page.locator('.tree-item[data-path="/notes/Welcome.md"]').click();
  await sleep(900);

  await page.keyboard.press("Alt+t");
  await sleep(1400);
  await page.keyboard.press("Escape");
  await sleep(300);

  const video = page.video();
  await context.close();
  const source = await video.path();

  const gif = join(outDir, "demo.gif");
  const filters = [
    "fps=8",
    "scale=760:-1:flags=lanczos",
    "split[a][b]",
    "[a]palettegen=max_colors=96[p]",
    "[b][p]paletteuse=dither=none",
  ];
  try {
    execFileSync(
      "ffmpeg",
      ["-y", "-ss", "0.6", "-i", source, "-vf", filters.join(","), "-loop", "0", gif],
      { stdio: "ignore" },
    );
  } catch (error) {
    console.warn("ffmpeg could not build the GIF:", error.message);
  }
  await rm(videoDir, { recursive: true, force: true });
  return existsSync(gif) ? gif : null;
}

async function optimize(files) {
  for (const file of files) {
    try {
      execFileSync("oxipng", ["-o", "4", "--strip", "safe", file], { stdio: "ignore" });
    } catch {
      // optional tool
    }
  }
}

const notes = async (page) => {
  await page.waitForSelector(".notes-app");
};

const intentBar = async (page) => {
  await page.keyboard.press("Control+k");
  await typeInto(page, ".intent-input", "open");
  await page.waitForTimeout(450);
};

const files = async (page) => {
  await page.keyboard.press("Alt+2");
  await page.waitForSelector(".files-app");
  await page.locator('.tree-item[data-path="/notes"]').click();
  await page.locator('.tree-item[data-path="/projects"]').click();
  await page.locator('.tree-item[data-path="/notes/Welcome.md"]').click();
  await page.waitForTimeout(500);
};

const terminal = async (page) => {
  await page.keyboard.press("Alt+4");
  await page.waitForSelector(".terminal-app");
  for (const line of ["ls /", "tree /projects", "cat /system/manifest.md"]) {
    await page.locator(".terminal-input").fill(line);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(220);
  }
  await page.waitForTimeout(400);
};

const timeTravel = async (page) => {
  for (const command of [
    "run mkdir /archive",
    "run write /notes/Plan.md # Sprint plan",
    "run mkdir /projects/drafts",
  ]) {
    await page.keyboard.press("Control+k");
    await page.locator(".intent-input").fill(command);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
  }
  await page.keyboard.press("Alt+t");
  await page.waitForTimeout(500);
};

const settings = async (page) => {
  await page.keyboard.press("Alt+5");
  await page.waitForSelector(".settings-app");
  await page.locator(".theme-pack-grid").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
};

const lightPaper = async (page) => {
  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("theme light");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await page.keyboard.press("Alt+5");
  await page.waitForSelector(".settings-app");
  await page.locator(".theme-pack-button").filter({ hasText: "Paper" }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press("Alt+1");
  await page.waitForSelector(".notes-app");
  await page.waitForTimeout(400);
};

const canvasMode = async (page) => {
  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("mode canvas");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  await page.keyboard.press("Alt+2");
  await page.waitForSelector(".files-app");
  await page.locator('.tree-item[data-path="/projects"]').click();
  await page.waitForTimeout(500);
};

console.log("Building screenshots from", BASE);
await waitForServer();
const browser = await chromium.launch();

const onlyVideo = process.env.DOCS_ONLY_VIDEO === "1";

try {
  const filesWritten = [];
  if (!onlyVideo) {
    filesWritten.push(await shot(browser, "01-notes.png", notes));
    filesWritten.push(await shot(browser, "02-intent-bar.png", intentBar));
    filesWritten.push(await shot(browser, "03-files.png", files));
    filesWritten.push(await shot(browser, "04-terminal.png", terminal));
    filesWritten.push(await shot(browser, "05-time-travel.png", timeTravel));
    filesWritten.push(await shot(browser, "06-settings.png", settings));
    filesWritten.push(
      await shot(browser, "07-light-paper.png", lightPaper, { colorScheme: "light" }),
    );
    filesWritten.push(await shot(browser, "08-canvas-mode.png", canvasMode));
  }

  const gif = await makeVideo(browser);
  if (gif) filesWritten.push(gif);
  await optimize(filesWritten.filter((file) => file.endsWith(".png")));

  for (const file of filesWritten) {
    const info = await stat(file);
    console.log(`  ${file.replace(root + "/", "")}  ${(info.size / 1024).toFixed(1)} KB`);
  }
  if (gif) {
    const gifInfo = await stat(gif);
    if (gifInfo.size > 3 * 1024 * 1024) {
      console.warn("demo.gif is over 3 MB; lower fps or scale in scripts/capture-docs.mjs");
    }
  }
  const extras = (await readdir(outDir)).filter((name) => !/\.(png|gif)$/.test(name));
  for (const extra of extras) console.warn("unexpected file in docs/screenshots:", extra);
} finally {
  await browser.close();
  stopServer();
}
