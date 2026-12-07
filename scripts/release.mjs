#!/usr/bin/env node
/**
 * Cut a release: one command, and the three promises a tag makes.
 *
 *   node scripts/release.mjs 0.4.0 --dry-run   # check everything, change nothing
 *   node scripts/release.mjs 0.4.0             # fast gate, then publish
 *   node scripts/release.mjs 0.4.0 --full      # plus e2e on all three engines
 *
 * A tag says three things: the changelog explains it, the gate was green, and the
 * demo runs it. On 2026-12-07 four tags went out in one evening — two of them for
 * documentation — and one of them shipped while the demo still served the previous
 * build. The tags were honest; they just did not mean anything. See docs/RELEASING.md.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const FULL = args.includes("--full");
const version = args.find((arg) => !arg.startsWith("-"));

const IDENTITY = ["-c", "user.name=AETHER OS contributors", "-c", "user.email=contributors@aether.invalid"];
const DEMO = "https://arcana_morior.codeberg.page/aether-os/";

const say = (message) => console.log(`${DRY ? "[dry-run] " : ""}${message}`);
const fail = (message) => {
  console.error(`\nrelease: ${message}`);
  process.exit(1);
};

/** Runs a command with inherited output; returns stdout when captured. */
const run = (command, commandArgs, { capture = false } = {}) =>
  execFileSync(command, commandArgs, {
    cwd: root,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });

const git = (commandArgs, options) => run("git", commandArgs, options);

if (!version) fail("usage: node scripts/release.mjs <version> [--full] [--dry-run]");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`"${version}" is not a version (expected 1.2.3)`);

/* 1. The tree has to be what the tag will point at. */
const dirty = git(["status", "--porcelain"], { capture: true }).trim();
if (dirty) {
  const paths = dirty.split("\n").length;
  if (DRY) say(`${paths} uncommitted path(s) — a real run would refuse this`);
  else fail(`${paths} uncommitted path(s): commit or stash them, the tag must be what you tested`);
}

/* 2. The version has to move forward. */
const lastTag = git(["tag", "-l", "v*", "--sort=-v:refname"], { capture: true }).trim().split("\n")[0] ?? "";
const last = lastTag.replace(/^v/, "");
const order = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};
if (last && order(version, last) <= 0) fail(`${version} is not greater than the last tag (${lastTag})`);

/* 3. The changelog has to explain it. Written by a person, checked by a machine. */
const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
const heading = new RegExp(`^## ${version.replace(/\./g, "\\.")} — \\d{4}-\\d{2}-\\d{2}$`, "m");
if (!heading.test(changelog)) {
  fail(
    `CHANGELOG.md has no "## ${version} — YYYY-MM-DD" section.\n` +
      "Write what changed and why; the release does not invent prose.",
  );
}

/* 4. The gate. Same command a contributor runs, plus the two project-specific gates. */
const gate = ["run", "verify"].join(" ");
say(`gate: npm ${gate} · i18n:audit · publish:check${FULL ? " · e2e on three engines" : ""}`);
if (!DRY) {
  run("npm", ["run", "verify"]);
  run("npm", ["run", "i18n:audit"]);
  run("npm", ["run", "publish:check"]);
  if (FULL) run("npm", ["run", "test:e2e:all"]);
}

/* 5. Publish: tag, both remotes, then check they agree. */
say(`tag v${version}`);
if (!DRY) {
  run("git", [...IDENTITY, "tag", "-a", `v${version}`, "-m", `AETHER OS ${version}`]);
  run("bash", ["scripts/push-both.sh", "main"]);
}

const expected = DRY ? "(current HEAD)" : git(["rev-parse", "HEAD"], { capture: true }).trim();
for (const remote of ["origin", "mirror"]) {
  if (DRY) {
    say(`verify ${remote}: main and v${version} at HEAD`);
    continue;
  }
  const head = git(["ls-remote", remote, "refs/heads/main"], { capture: true }).trim().split("\t")[0];
  const tag = git(["ls-remote", "--tags", remote, `refs/tags/v${version}^{}`, `refs/tags/v${version}`], {
    capture: true,
  }).trim();
  if (head !== expected) fail(`${remote}: main is at ${head.slice(0, 8)}, expected ${expected.slice(0, 8)}`);
  if (!tag) fail(`${remote}: tag v${version} did not arrive`);
  say(`${remote}: main and v${version} agree`);
}

/* 6. The demo, because "released" includes the thing people open. */
say(`deploy the demo from this commit`);
const released = { code: 0, out: "" };
if (DRY) {
  say(`verify ${DEMO} answers`);
} else {
  try {
    const out = run("node", ["scripts/deploy-pages.mjs", "--push"], { capture: true });
    released.out = out.trim();
    say(`demo: ${released.out.split("\n").pop()}`);
  } catch (error) {
    fail(`the demo deploy failed: ${String(error.stderr ?? error).trim().split("\n")[0]}`);
  }
  const code = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", DEMO], {
    encoding: "utf8",
  });
  if (code !== "200") fail(`${DEMO} answered ${code} after deploying`);
  say(`demo answers 200`);
}

console.log(`
${DRY ? "dry run complete — nothing was changed" : `released ${version}`}
  commit   ${DRY ? "HEAD" : expected.slice(0, 8)}
  tag      v${version}
  remotes  origin, mirror
  demo     ${DEMO}
`);
