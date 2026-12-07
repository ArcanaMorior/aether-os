#!/usr/bin/env node
/**
 * The README quotes "N unit · M e2e" on its first screen. Both numbers are
 * measurable, and for a while they were simply remembered — which is how the front
 * page went on saying "7 languages" months after हिन्दी shipped. A number nobody
 * measures is a claim nobody maintains.
 *
 * This counts them the only way that cannot drift: by asking the test runners.
 *
 *   node scripts/readme-counts.mjs           # verify, exit 1 on mismatch
 *   node scripts/readme-counts.mjs --write   # rewrite the line
 *
 * It runs the unit suite (a few seconds) and asks Playwright to list the e2e tests
 * (no browser is launched). The e2e figure is per engine; the suite is written so
 * that chromium, firefox and webkit run the same tests, and a mismatch between them
 * is a separate question.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");

const run = (command, args) =>
  execFileSync(command, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const scratch = mkdtempSync(join(tmpdir(), "aether-counts-"));
let unit;
let e2e;
try {
  const reportPath = join(scratch, "unit.json");
  run("npx", ["vitest", "run", "--reporter=json", `--outputFile=${reportPath}`]);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  if (report.success !== true) {
    console.error("readme-counts: the unit suite did not pass, so its count means nothing");
    process.exit(1);
  }
  unit = report.numTotalTests;

  const listed = run("npx", ["playwright", "test", "--list", "--project=chromium"]);
  const match = /Total: (\d+) tests?/.exec(listed);
  if (!match) {
    console.error("readme-counts: could not read the Playwright total");
    process.exit(1);
  }
  e2e = Number(match[1]);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const line = `${unit} unit · ${e2e} e2e`;
const declared = /(\d+ unit · \d+ e2e)/.exec(readme);

if (!declared) {
  console.error(`readme-counts: README has no "N unit · M e2e" line to compare with ${line}`);
  process.exit(1);
}

if (declared[1] === line) {
  console.log(`readme-counts: ${line} — matches the runners`);
  process.exit(0);
}

if (process.argv.includes("--write")) {
  writeFileSync(readmePath, readme.replace(declared[1], line));
  console.log(`readme-counts: README updated — ${declared[1]} -> ${line}`);
  process.exit(0);
}

console.error(`readme-counts: README says "${declared[1]}", the runners say "${line}"`);
console.error("run `node scripts/readme-counts.mjs --write` and commit the result");
process.exit(1);
