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
  // i18n adds ~2 KB of lookup/alias machinery to the entry; the dictionaries
  // live in per-locale chunks and never count against it.
  // Linked sessions (kernel/link.ts) add ~1 KB: the kernel wires the link at
  // boot, so it belongs on the critical path rather than in a lazy chunk.
  entryJs: 36,
  entryCss: 12,
  moduleJs: 12,
  moduleCss: 10,
  totalJs: 90,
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
    return { file, kind, entry, raw, gzip };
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
      ? limits.moduleJs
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
