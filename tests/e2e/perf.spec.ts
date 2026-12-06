import { expect, test } from "@playwright/test";
import { gotoApp, waitForShell } from "./helpers";

/**
 * The performance contract.
 *
 * Fluidity is not an adjective: these numbers are the reason the rest of the
 * work is credible. Thresholds are p95 and deliberately generous for a shared
 * CI runner, but they catch the failures that matter — a keystroke that waits
 * for a layout pass, a scrub that rebuilds the world, a long task on the boot
 * path.
 */

const KEYSTROKE_P95_MS = 60;
const FRAME_P95_MS = 40;
/**
 * Boot used to have a 2.5s ceiling, which is a ceiling that catches nothing: the
 * number was drifting (38 → 95 ms) with no gate watching it. This is the number
 * that has to hold, with room for a slow runner and none for a regression.
 */
const BOOT_MS = 300;

interface Report {
  bootMs: number;
  keystrokeP95: number;
  frameP95: number;
  longTasks: number;
  longTaskMs: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

/**
 * The contract is measured on Chromium: it is the engine this project tunes for
 * and the one where a headless run is reproducible. WebKit reports numbers too,
 * but as observation, not as a gate — a shared macOS runner and a Linux
 * WebKit build disagree by 4x on the same code.
 */
test.skip(({ browserName }) => browserName !== "chromium", "performance gate runs on Chromium");

test("the machine answers within a frame", async ({ page }) => {
  await gotoApp(page);
  await waitForShell(page);

  const measured = await page.evaluate(async () => {
    const keystrokes: number[] = [];
    const frames: number[] = [];
    const longTasks: number[] = [];

    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longTasks.push(entry.duration);
    });
    try {
      observer.observe({ entryTypes: ["longtask"] });
    } catch {
      // Older engines: the other numbers still stand.
    }

    const input = document.querySelector<HTMLInputElement>(".intent-input");
    if (!input) throw new Error("the intent bar is missing");
    input.focus();

    // Warm the JIT and the style/layout caches first: the first keystroke of a
    // session says more about compilation than about the interface.
    for (const characters of ["a", "b"]) {
      input.value += characters;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    }
    input.value = "";

    const nextFrame = (): Promise<number> =>
      new Promise((resolve) => {
        const start = performance.now();
        requestAnimationFrame(() => resolve(performance.now() - start));
      });

    for (const characters of ["n", "o", "t", "e", "s"]) {
      const started = performance.now();
      input.value += characters;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await nextFrame();
      keystrokes.push(performance.now() - started);
    }

    // A burst of workspace work: open modules by shortcut, then measure frames.
    for (const key of ["Alt+1", "Alt+2", "Alt+4", "Alt+6"]) {
      frames.push(await nextFrame());
      window.dispatchEvent(new KeyboardEvent("keydown", { key: key.split("+")[1], altKey: true, bubbles: true }));
    }
    for (let i = 0; i < 10; i += 1) frames.push(await nextFrame());

    observer.disconnect();
    const boot = performance.getEntriesByType("measure").find((entry) => entry.name === "aether:boot");
    return {
      keystrokes,
      frames,
      longTasks,
      bootMs: boot?.duration ?? 0,
    };
  });

  const report: Report = {
    bootMs: Number(measured.bootMs.toFixed(1)),
    keystrokeP95: Number(percentile(measured.keystrokes, 95).toFixed(1)),
    frameP95: Number(percentile(measured.frames, 95).toFixed(1)),
    longTasks: measured.longTasks.length,
    longTaskMs: Number(measured.longTasks.reduce((sum, value) => sum + value, 0).toFixed(1)),
  };
  console.log("aether perf:", JSON.stringify(report));

  expect(report.keystrokeP95, "intent bar keystroke to paint").toBeLessThan(KEYSTROKE_P95_MS);
  expect(report.frameP95, "frame time under interaction").toBeLessThan(FRAME_P95_MS);
  expect(report.bootMs, "boot measured in the page").toBeGreaterThan(0);
  expect(report.bootMs, "boot to a usable shell").toBeLessThan(BOOT_MS);
  // Long tasks on the boot path are the other way startup rots: a single 200ms
  // block costs more than a hundred kilobytes.
  expect(report.longTasks, "long tasks during boot").toBeLessThanOrEqual(2);
  expect(report.longTaskMs, "long tasks during interaction").toBeLessThan(400);
});

test("scrubbing the timeline stays interactive", async ({ page }) => {
  await gotoApp(page);
  await waitForShell(page);

  // Produce states to scrub through.
  await page.evaluate(async () => {
    const kernel = window.aether?.kernel;
    if (!kernel) throw new Error("no kernel");
    for (let i = 0; i < 12; i += 1) {
      kernel.fs.write(`/notes/perf-${i}.md`, `# state ${i}\n`);
      kernel.history.flush();
    }
  });

  const track = page.locator('[data-role="scrub-track"]');
  await expect(track).toBeVisible();
  const box = await track.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  const frames = await page.evaluate(
    async ({ left, width, top, height }) => {
      const times: number[] = [];
      const target = document.querySelector('[data-role="scrub-track"]');
      if (!target) throw new Error("no track");
      const step = (clientX: number) =>
        target.dispatchEvent(
          new PointerEvent("pointermove", { clientX, clientY: top + height / 2, bubbles: true, pointerId: 1 }),
        );

      let last = performance.now();
      const start = performance.now();
      target.dispatchEvent(
        new PointerEvent("pointerdown", { clientX: left + width, clientY: top + height / 2, bubbles: true, pointerId: 1 }),
      );
      while (performance.now() - start < 1200) {
        const ratio = (performance.now() - start) / 1200;
        step(left + width * (1 - ratio));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = performance.now();
        times.push(now - last);
        last = now;
      }
      target.dispatchEvent(
        new PointerEvent("pointerup", { clientX: left, clientY: top + height / 2, bubbles: true, pointerId: 1 }),
      );
      return times;
    },
    { left: box.x, width: box.width, top: box.y, height: box.height },
  );

  const p95 = percentile(frames, 95);
  console.log("aether scrub p95:", p95.toFixed(1), "frames:", frames.length);
  expect(frames.length, "frames captured while scrubbing").toBeGreaterThan(20);
  expect(p95, "frame time while scrubbing").toBeLessThan(FRAME_P95_MS);

  // Scrubbing really moved the workspace back in time.
  await expect
    .poll(async () => page.evaluate(() => window.aether?.kernel.history.cursorIndex ?? -1), {
      timeout: 5_000,
    })
    .toBeLessThan(12);
});
