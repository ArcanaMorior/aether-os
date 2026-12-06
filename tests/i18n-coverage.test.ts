import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { it as italian } from "../src/locales/it";
import { t } from "../src/shared/i18n";

/**
 * The interface is bilingual, so a new string without a translation is a bug that
 * nobody notices until an Italian user sees half a sentence in English. This test
 * fails the build instead.
 *
 * Strings that are deliberately identical in both languages (brand names, symbols)
 * are listed below with the reason.
 */
const SAME_IN_BOTH = new Set([
  "AETHER",
  "AETHER / Stage",
  "AETHER OS",
  "OS",
  "Digest",
  "Link",
  "Flows",
  "Lenses",
  "Instruments",
  "Modules",
  "Monitor",
  "Notes",
  "Terminal",
  "Files",
  "Settings",
  "Lab",
  "Pipes",
  "Time",
  "IDLE",
  "LIVE",
  "READY",
  "REFUSED",
  "DROPPED",
  "APPLIED",
  "TICKED",
  "NOTHING",
  "Mod",
  "intent",
  "keys",
  "VFS",
  "Automatic",
  "English",
  "Italiano",
  "Command",
  "Mod+W",
  "Alt 1–6",
]);

const here = dirname(fileURLToPath(import.meta.url));

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** Every literal passed to `t("…")`, via the real module so escapes agree. */
function usedStrings(): Set<string> {
  const found = new Set<string>();
  for (const file of sourceFiles(join(here, "..", "src"))) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")/g)) {
      try {
        found.add(JSON.parse(match[1] ?? '""') as string);
      } catch {
        // A malformed literal would fail typecheck, not this test.
      }
    }
  }
  return found;
}

describe("Italian coverage", () => {
  it("translates every literal string the interface asks for", () => {
    const missing = [...usedStrings()].filter((key) => {
      if (key.length === 0 || SAME_IN_BOTH.has(key)) return false;
      return italian[key] === undefined;
    });
    expect(missing, `untranslated: ${missing.join(" | ")}`).toEqual([]);
  });

  it("keeps the fallback honest: an unknown string passes through", () => {
    expect(t("A string no locale knows")).toBe("A string no locale knows");
  });
});
