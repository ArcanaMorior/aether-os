#!/usr/bin/env node
/**
 * Gzip budget gate. Run after `vite build`.
 * Protects the zero-bloat promise in AGENTS.md on low-end hardware.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const assets = join(root, "dist", "assets");

if (!statSafe(assets)) {
  console.error("dist/assets is missing. Run `npm run build` first.");
  process.exit(1);
}

const KB = 1024;
const limits = {
  // The entry is now the app shell itself: kernel + orchestrator + commands.
  // Everything that can be split out has been (pipeboard, timeline, help, PWA,
  // the store, crypto and the unlock gate are all separate chunks).
  // History: 34 (i18n) -> 36 (linked sessions) -> 37 (workspace store) ->
  // 38 (timeline branches) -> 39 (recipes: a saved chain is kernel state) ->
  // 40 (live recipes: the kernel must know what a flow produced).
  // Rule: a raise must name the feature paying for it in the same commit, and
  // every screen that can be split stays split (eleven chunks today).
  // Next raise requires removing something from the entry: the named candidate
  // is command registration, which can run a tick after first paint.
  entryJs: 40,
  entryCss: 12,
  moduleJs: 12,
  // Locales are lazy, fetched only for the resolved language, and grow with the
  // number of UI strings (597 in Italian today). They are not on any path.
  localeJs: 15,
  moduleCss: 10,
  // The total counts every chunk, including the ones this design deliberately
  // splits out (13 today: locales, six modules, four shell surfaces, storage,
  // crypto, the live runner). It rises when a capability arrives, not when a
  // chunk does: a split never changes this number's meaning, it moves bytes
  // from entry into a chunk the user only fetches when they use it.
  totalJs: 100,
  totalCss: 40,
};

const files = readdirSync(assets).filter((file) => /\.(js|css)$/.test(file));
const rows = files
  .map((file) => {
    const path = join(assets, file);
    const raw = statSync(path).size;
    const gzip = gzipSync(readFileSync(path)).length;
    const kind = file.endsWith(".css") ? "css" : "js";
    const entry = file.startsWith("index-");
    // Locale dictionaries are lazy chunks with their own ceiling.
    const locale = /^(it|en)-[\w-]+\.js$/.test(file);
    return { file, kind, entry, locale, raw, gzip };
  })
  .sort((a, b) => a.kind.localeCompare(b.kind) || b.gzip - a.gzip);

let failed = false;
for (const row of rows) {
  const gzipKb = row.gzip / KB;
  const limit = row.entry
    ? row.kind === "js"
      ? limits.entryJs
      : limits.entryCss
    : row.kind === "js"
      ? row.locale
        ? limits.localeJs
        : limits.moduleJs
      : limits.moduleCss;
  const ok = gzipKb <= limit;
  if (!ok) failed = true;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${relative(root, join(assets, row.file)).padEnd(42)} ` +
      `${(row.raw / KB).toFixed(1).padStart(7)} KB raw · ${gzipKb.toFixed(1).padStart(5)} KB gz · limit ${limit} KB`,
  );
}

const totals = rows.reduce(
  (acc, row) => {
    acc[row.kind] += row.gzip;
    return acc;
  },
  { js: 0, css: 0 },
);

for (const [kind, total] of Object.entries(totals)) {
  const limit = kind === "js" ? limits.totalJs : limits.totalCss;
  const totalKb = total / KB;
  const ok = totalKb <= limit;
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  total ${kind.toUpperCase()} ${totalKb.toFixed(1)} KB gz · limit ${limit} KB`);
}

console.log(failed ? "\nBudget exceeded." : "\nBudget OK.");
process.exit(failed ? 1 : 0);

function statSafe(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
