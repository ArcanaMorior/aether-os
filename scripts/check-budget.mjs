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
  // Two different questions, two different numbers.
  //
  // entryJs is the hot path: the code that must parse and run before anything
  // is on screen. It is the only size the user feels as "startup".
  // Raised for installable modules: the registry parses and registers them at
  // boot because they are apps in the rail. Everything else (loader, panel,
  // capability helpers) is lazy.
  // 47: the lens registry is kernel state (a pinned query must survive the
  // dock being closed), and it loads with the workspace.
  // 48: the split stage (a pinned layer is shell state) and the rail as a drop
  // target live in the hot path.
  // 49: the blob store. Bytes are workspace state (they must survive an unmount
  // and travel in a bundle), so the store lives beside the filesystem.
  // 50: the query chips. They are part of the blank intent bar — the most seen
  // surface in the system — so they cannot be lazy without adding latency to the
  // thing they exist to make usable. The trade is deliberate: 0.9 KB of entry for
  // a query language that a non-technical operator can learn by clicking.
  // 51: the language registry and the plural rules. `t()` is called from every
  // module synchronously, so the table of languages and `Intl.PluralRules` cannot
  // be lazy; the dictionaries themselves remain one lazy chunk per language.
  // 52: failure reporting on the hot path. Every lazy overlay entry point now
  // catches a missing chunk and notifies, and the preset picker renders a state
  // with the reason instead of spinning. That code runs before anything else and
  // cannot be lazy itself; the alternative was silence, which cost more.
  entryJs: 52,
  entryCss: 14,
  // moduleJs / localeJs are lazy chunks: fetched when a surface is used, and
  // never on the first paint.
  moduleJs: 14,
  // Locales grow with UI copy and are fetched only for the resolved language.
  // 19: the presets (four full cards) and the query chips. Every string here is
  // a complete Italian sentence instead of half a sentence in English; the cost
  // is paid only by readers of that language, and never on the first paint.
  // 24: Cyrillic and CJK. A Russian dictionary is roughly twice the bytes of the
  // same copy in Latin script because every character is two bytes in UTF-8, and
  // Chinese needs three. The ceiling follows the encoding, not the amount of copy.
  localeJs: 24,
  moduleCss: 10,
  // totalJs is hygiene, not latency: it counts every chunk that exists. It was
  // historically kept near the real size, which turned it into a brake on
  // capability for no user-visible gain. A desktop OS ships gigabytes and feels
  // instant because its hot path is small; the same is true here.
  totalJs: 250,
  // Dictionaries are content, not code, and exactly one is ever fetched. Counting
  // them in the code total conflated two questions — "is the program small?" and
  // "how many languages ship?" — and answered neither. They keep their own
  // ceiling, and every chunk is still individually capped by `localeJs`.
  totalLocaleJs: 200,
  totalCss: 60,
};

const files = readdirSync(assets).filter((file) => /\.(js|css)$/.test(file));
const rows = files
  .map((file) => {
    const path = join(assets, file);
    const raw = statSync(path).size;
    const gzip = gzipSync(readFileSync(path)).length;
    const kind = file.endsWith(".css") ? "css" : "js";
    // The entry keeps a stable name (see vite.config.ts); its stylesheet keeps the
    // "index-" prefix, so both spellings mean "hot path".
    const entry = file === "entry.js" || file.startsWith("index-");
    // Locale dictionaries are lazy chunks with their own ceiling. Adding a
    // language means adding its tag here too — `tests/i18n-coverage.test.ts`
    // is what proves the language itself is complete.
    const locale = /^(en|it|es|fr|de|pt-BR|nl|pl|ru|tr|zh-Hans|hi)-[\w-]+\.js$/.test(file);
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
    if (row.kind === "js" && row.locale) acc.locale += row.gzip;
    else acc[row.kind] += row.gzip;
    return acc;
  },
  { js: 0, css: 0, locale: 0 },
);

const report = [
  ["JS (code)", totals.js, limits.totalJs],
  ["JS (locales)", totals.locale, limits.totalLocaleJs],
  ["CSS", totals.css, limits.totalCss],
];
for (const [label, total, limit] of report) {
  const totalKb = total / KB;
  const ok = totalKb <= limit;
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  total ${label} ${totalKb.toFixed(1)} KB gz · limit ${limit} KB`);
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
