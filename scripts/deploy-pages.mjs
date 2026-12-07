#!/usr/bin/env node
/**
 * Deploy the demo to the `pages` branch.
 *
 * The rule this script exists for: **never delete a file the old page still
 * references.** git-pages serves the branch as-is and the CDN keeps `index.html`
 * for a minute with `stale-while-revalidate` for an hour, so a visitor can load a
 * page that points at a bundle which a naive deploy has already removed. The
 * result is a black screen, and a reload keeps hitting the same stale page.
 *
 * So the branch accumulates: new files are written, old hashed assets stay until
 * they are pruned by a human who is looking at the size. A stale page then boots
 * an older version of the app instead of dying — which is the right failure.
 *
 * Usage: node scripts/deploy-pages.mjs [--push]
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const PUSH = process.argv.includes("--push");
const WORKTREE = mkdtempSync(join(tmpdir(), "aether-pages-"));
/** Above this, the branch is worth a human's attention. */
const WARN_BYTES = 6_000_000;

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  }).trim();

const git = (...args) => run("git", args, root);
// The worktree, not the main checkout: passing a string where execFileSync
// expects options silently ran every command in the project repository — it
// committed a "demo build" straight onto `main`. Options, never a path.
const gitIn = (...args) => run("git", args, { cwd: WORKTREE });

console.log("1/5 build with the project base path");
run("npm", ["run", "build"], { env: { ...process.env, AETHER_BASE: "/aether-os/" } });

console.log("2/5 check out the pages branch in a temporary worktree");
git("fetch", "-q", "origin", "pages");
git("worktree", "add", "-q", "--detach", WORKTREE, "origin/pages");

console.log("3/5 copy the new build over the old one (nothing is removed)");
const before = new Set(readdirSync(join(WORKTREE, "assets")));
cpSync(join(root, "dist"), WORKTREE, { recursive: true });
writeFileSync(
  join(WORKTREE, "README.md"),
  "# AETHER OS — demo build\n\nBuilt from `main` with `AETHER_BASE=/aether-os/`.\nSource: https://codeberg.org/Arcana_Morior/aether-os\n",
);
const after = readdirSync(join(WORKTREE, "assets"));
const kept = after.filter((file) => before.has(file) && !existsSync(join(root, "dist", "assets", file)));

console.log("4/5 commit");
// Ask git what is staged instead of reading a failure: "nothing to commit" goes
// to stdout, and a message-less error was the least useful thing this script did.
gitIn("add", "-A");
const staged = gitIn("status", "--porcelain");
let changed = staged.length > 0;
if (!changed) {
  console.log("    nothing new to publish: the build is identical");
} else {
  gitIn(
    "-c",
    "user.name=AETHER OS contributors",
    "-c",
    "user.email=contributors@aether.invalid",
    "commit",
    "-qm",
    `build: demo (${new Date().toISOString().slice(0, 16).replace("T", " ")}) — ${kept.length} previous asset(s) kept so cached pages still boot`,
  );
}

const bytes = after.reduce((sum, file) => sum + statSync(join(WORKTREE, "assets", file)).size, 0);
console.log(`    branch assets: ${after.length} files · ${(bytes / 1024 / 1024).toFixed(1)} MB`);
if (bytes > WARN_BYTES) {
  console.log("    ! above 6 MB: prune the oldest hashed assets by hand, they are only there for stale pages");
}

console.log(`5/5 ${PUSH ? "push" : "dry run (add --push to publish)"}`);
if (PUSH && changed) {
  try {
    gitIn("push", "-q", "origin", "HEAD:pages");
  } catch (error) {
    // Someone (or a previous run) moved the branch while this build was in flight.
    // The work is still in the worktree; say so instead of printing a stack trace.
    console.error("push rejected: the pages branch moved while deploying. Run again.");
    console.error(String(error?.stderr ?? error).split("\n").slice(0, 3).join("\n"));
    process.exitCode = 1;
  }
}

// Read the hash before the worktree disappears: asking git in a removed
// directory is an error, and it used to be thrown *after* a successful push.
const published = changed ? gitIn("rev-parse", "--short", "HEAD") : null;
git("worktree", "remove", "--force", WORKTREE);
rmSync(WORKTREE, { recursive: true, force: true });
if (published) console.log(`\ndone — ${published}`);
