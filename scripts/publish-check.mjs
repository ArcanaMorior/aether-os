#!/usr/bin/env node
/**
 * Pre-publication check for a repository that is about to leave the machine.
 *
 * It is deliberately strict about the things that cannot be undone after the
 * first push — identity in history, placeholders in the security policy — and
 * merely informative about the things that can be fixed later.
 *
 *   npm run publish:check
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const failures = [];
const warnings = [];
const notes = [];

const read = (path) => {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return null;
  }
};
const git = (...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

// 1. History identity. Rewriting this after the first push rewrites a public
// history, so it is the one hard failure that has to be caught here.
const identities = [
  ...new Set(
    git("log", "--all", "--format=%an <%ae>|%cn <%ce>")
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => line.split("|")),
  ),
].sort();
if (identities.length === 0) failures.push("no commits: nothing to publish yet?");
for (const identity of identities) {
  const email = identity.slice(identity.indexOf("<") + 1, identity.lastIndexOf(">"));
  if (/localhost|\.invalid$|example\.(com|org)/i.test(email)) {
    notes.push(`placeholder identity in history: ${identity} (fine, but it will not link to an account)`);
  } else {
    notes.push(`public identity in history: ${identity}`);
  }
}

// 2. Placeholders that are promises to the reader.
const security = read("SECURITY.md") ?? "";
if (/<maintainer email>|<email>|<you>/i.test(security)) {
  failures.push("SECURITY.md still contains a <maintainer email> placeholder — fill it or remove the line");
}
const readme = read("README.md") ?? "";
if (!readme.trimStart().startsWith("# ")) failures.push("README.md does not start with a title");

// 3. Files a repository page needs.
for (const file of ["LICENSE", "README.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "SECURITY.md"]) {
  if (!existsSync(join(root, file))) failures.push(`missing ${file}`);
}

// 4. Metadata a forge shows next to the name.
const pkg = (() => {
  try {
    return JSON.parse(read("package.json") ?? "{}");
  } catch {
    failures.push("package.json is not valid JSON");
    return {};
  }
})();
if (!pkg.license) failures.push("package.json has no licence field");
if (!pkg.repository) warnings.push("package.json has no repository field (add the Codeberg URL after creating it)");
if (!pkg.author) notes.push("package.json has no author field (optional)");

// 5. Things that must never be tracked.
const tracked = git("ls-files").split("\n").filter(Boolean);
const junk = tracked.filter(
  (file) =>
    file.startsWith("dist/") ||
    file.startsWith("test-results/") ||
    file.startsWith("node_modules/") ||
    file.startsWith("playwright-report/") ||
    /^dbg.*\.mjs$/.test(file),
);
if (junk.length > 0) failures.push(`tracked build or scratch files: ${junk.slice(0, 5).join(", ")}`);

// 6. Secrets in the tree, by the shapes that actually leak.
const secretShapes =
  /(?:api[_-]?key|secret|token|passphrase|password)\s*[:=]\s*["'][^"']{16,}["']|BEGIN [A-Z ]*PRIVATE KEY/i;
/** A documented example is not a leak — but it must look like one. */
const PLACEHOLDER = /pick-|your[-_ ]|example|placeholder|<[a-z-]+>|changeme|xxxx|dummy/i;
const suspects = [];
for (const file of tracked) {
  if (!/\.(ts|js|mjs|json|ya?ml|md|sh)$/.test(file)) continue;
  const text = read(file);
  if (!text) continue;
  const hits = text.split("\n").filter((line) => secretShapes.test(line));
  if (hits.length === 0) continue;
  const real = hits.filter((line) => !PLACEHOLDER.test(line));
  if (real.length > 0) {
    suspects.push(file);
    failures.push(`${file}: line looks like secret material — ${real[0].trim().slice(0, 60)}`);
  } else {
    notes.push(`${file}: documented placeholder token, not a secret`);
  }
}

// 7. The numbers on the front page. "421 unit · 134 e2e" is a credibility claim, and
// a claim nobody measures rots — the README said "7 languages" for months after
// हिन्दी shipped. This runs both runners, so it costs a few seconds and is a release
// check rather than a per-commit one.
try {
  execFileSync(process.execPath, [join(root, "scripts/readme-counts.mjs")], {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
  });
  notes.push("README test counts match the runners");
} catch (error) {
  const detail = String(error.stderr ?? error.message).trim().split("\n")[0];
  failures.push(`README test counts: ${detail}`);
}

// 8. The working tree, because a pushed branch is what people see.
const dirty = git("status", "--porcelain");
if (dirty) warnings.push(`uncommitted changes (${dirty.split("\n").length} paths) — the push sends commits, not the working tree`);

const remote = git("remote", "-v");
const branch = git("branch", "--show-current");
const tags = git("tag", "-l").split("\n").filter(Boolean);

console.log("pre-publication check\n");
console.log(`  branch      ${branch || "(detached)"}`);
console.log(`  commits     ${git("rev-list", "--count", "HEAD")}`);
console.log(`  tags        ${tags.join(", ") || "(none)"}`);
const remotes = remote
  ? remote.split("\n").map((line) => line.split(/\s+/)[0]).filter((name, index, all) => all.indexOf(name) === index)
  : [];
console.log(`  remotes     ${remotes.length > 0 ? remotes.join(", ") : "(none yet — add the Codeberg URL)"}`);
console.log(`  identities  ${identities.length} distinct`);
console.log();

for (const note of notes) console.log(`  note    ${note}`);
for (const warning of warnings) console.log(`  WARN    ${warning}`);
for (const failure of failures) console.log(`  FAIL    ${failure}`);

if (failures.length > 0) {
  console.log(`\n${failures.length} thing(s) to fix before pushing.`);
  process.exit(1);
}
console.log("\nReady to push. Next: git remote add origin <url> && git push -u origin " + (branch || "main") + " --tags");
