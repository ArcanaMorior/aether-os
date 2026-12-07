import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, beforeAll } from "vitest";
import {
  LOCALES,
  hasLoader,
  localeMeta,
  registerTranslations,
  translationsFor,
  type LocaleId,
} from "../src/shared/i18n";
import { loadAllPresets } from "../src/kernel/presets";
import { QUERY_CHIPS } from "../src/shell/query-chips";
import { APP_DEFINITIONS } from "../src/apps/registry";

/**
 * The i18n gate: the whole promise of "pick a language and everything is in it".
 *
 * It is a test rather than a report because a report has to be read. It checks,
 * for **every** registered language:
 *
 * 1. **Coverage** — every string the interface asks for has an entry. A missing
 *    key falls back to English, which is exactly the half-sentence nobody
 *    notices until a user sees it.
 * 2. **Placeholders** — `{count}`, `{path}`… are identical between source and
 *    translation. A dropped placeholder is a sentence that silently loses data.
 * 3. **Plurals** — a `…|few` entry uses a category the language actually has
 *    (Polish four, Arabic six, Japanese one). A category a language does not
 *    have is dead code; a missing one falls back, which is safe but visible here.
 * 4. **Nothing empty** — a blank translation is worse than English.
 *
 * The table it prints is the audit: `npm run i18n:audit`.
 */

const here = dirname(fileURLToPath(import.meta.url));

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** Every literal passed to `t("…")` in the source, via JSON so escapes agree. */
function literalStrings(): Set<string> {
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

/** Strings passed to `t()` through a variable: presets and query chips. */
async function indirectStrings(): Promise<Set<string>> {
  const out = new Set<string>();
  for (const preset of await loadAllPresets()) {
    out.add(preset.title);
    out.add(preset.summary);
    out.add(preset.firstMove);
  }
  for (const chip of QUERY_CHIPS) out.add(chip.label);
  // Module names and taglines are passed to `t()` through a variable too — the
  // rail showed "Modules" in English in a Hindi session because the gate only
  // looked at literals.
  for (const app of APP_DEFINITIONS) {
    out.add(app.name);
    out.add(app.tagline);
  }
  return out;
}

/** Strings that are deliberately identical everywhere: brand and protocol. */
const ALLOW_IDENTICAL = new Set([
  "AETHER",
  "AETHER / Stage".replace("Stage", "Stage"),
  "AETHER OS {version} — {modules} modules live, {nodes} fs nodes.",
  "OS",
  "IDLE",
  "LIVE",
  "READY",
  "REFUSED",
  "DROPPED",
  "APPLIED",
  "TICKED",
  "NOTHING",
  "Mod",
  "Alt 1–{last}",
  "intent",
  "keys",
  "vfs://local",
  "aether",
  "ctx",
  "base",
  "empty",
  "n/a",
  "now",
  "(empty file)",
  "0 B",
]);

/** The plural categories a language actually distinguishes (CLDR via Intl). */
function pluralCategories(locale: LocaleId): string[] {
  try {
    return [...new Intl.PluralRules(localeMeta(locale).tag).resolvedOptions().pluralCategories];
  } catch {
    return ["other"];
  }
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
}

interface Row {
  locale: LocaleId;
  label: string;
  reviewed: boolean;
  strings: number;
  missing: number;
  placeholderIssues: number;
  pluralIssues: number;
  empty: number;
  identical: number;
}

const EXTRA: Set<string> = new Set();
const LITERALS: Set<string> = new Set();

beforeAll(async () => {
  // Locale chunks are dynamic imports in the app; here they are fetched the same
  // way, so the test proves the real loader shape and not a copy of it.
  for (const meta of LOCALES) {
    if (meta.id === "en") continue;
    const modules = (await import(`../src/locales/${meta.id}.ts`)) as Record<string, Record<string, string>>;
    // `pt-BR` is not a valid identifier: the chunk exports `ptBR`. The same rule
    // covers `zh-Hans` → `zhHans`, so a new tag cannot silently load nothing.
    const exported = meta.id.replace(/-([A-Za-z])/g, (_match, letter: string) => letter.toUpperCase());
    registerTranslations(meta.id, modules[meta.id] ?? modules[exported] ?? {});
  }
  for (const key of literalStrings()) LITERALS.add(key);
  for (const key of await indirectStrings()) EXTRA.add(key);
});

describe("i18n audit", () => {
  const rows: Row[] = [];

  it("builds the table", async () => {
    for (const meta of LOCALES) {
      if (meta.id === "en") continue;
      const table = translationsFor(meta.id);
      const categories = new Set(pluralCategories(meta.id));
      let placeholderIssues = 0;
      let pluralIssues = 0;
      let empty = 0;
      let identical = 0;

      for (const key of Object.keys(table)) {
        const base = key.split("|")[0] ?? key;
        const value = table[key] ?? "";
        if (value.trim().length === 0) empty += 1;
        if (ALLOW_IDENTICAL.has(base)) continue;
        const wanted = placeholders(base);
        const got = placeholders(value);
        if (wanted.join(",") !== got.join(",")) placeholderIssues += 1;
        const bar = key.indexOf("|");
        if (bar > 0 && !categories.has(key.slice(bar + 1))) pluralIssues += 1;
        if (value === base && base.length > 3) identical += 1;
      }

      const needed = [...LITERALS, ...EXTRA];
      const missing = needed.filter((key) => {
        if (table[key] !== undefined) return false;
        // A plural language may provide only the categories it uses.
        return ![...categories].some((category) => table[`${key}|${category}`] !== undefined);
      });

      rows.push({
        locale: meta.id,
        label: meta.label,
        reviewed: meta.reviewed,
        strings: needed.length,
        missing: missing.length,
        placeholderIssues,
        pluralIssues,
        empty,
        identical,
      });

      expect(missing, `${meta.id}: untranslated → ${missing.slice(0, 8).join(" | ")}`).toEqual([]);
      expect(placeholderIssues, `${meta.id}: placeholders differ from the source`).toBe(0);
      expect(pluralIssues, `${meta.id}: plural categories the language does not have`).toBe(0);
      expect(empty, `${meta.id}: empty translations`).toBe(0);
    }

    const header = "| language | strings | missing | placeholders | plurals | empty | same as EN | reviewed |";
    const rule = "| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |";
    const body = rows.map(
      (row) =>
        `| ${row.label} (${row.locale}) | ${row.strings} | ${row.missing} | ${row.placeholderIssues} | ${row.pluralIssues} | ${row.empty} | ${row.identical} | ${row.reviewed ? "yes" : "draft"} |`,
    );
    console.log([header, rule, ...body].join("\n"));
  });

  it("every registered language has a loader and actually loads", async () => {
    // The dictionary can be perfect and never reach the user: the loader map is
    // the seam between "translated" and "translated in the app".
    const { loadTranslations, setLocaleSetting, getLocale, resetLocaleForTests } = await import(
      "../src/shared/i18n"
    );
    const before = getLocale();
    for (const meta of LOCALES) {
      expect(hasLoader(meta.id), `${meta.id} has no chunk loader`).toBe(true);
      if (meta.id === "en") continue;
      setLocaleSetting(meta.id);
      await loadTranslations(meta.id);
      expect(getLocale()).toBe(meta.id);
      expect(Object.keys(translationsFor(meta.id)).length).toBeGreaterThan(0);
    }
    setLocaleSetting(before);
    resetLocaleForTests();
  });

  it("a registered language is always complete", () => {
    // The registry is the promise: nothing incomplete is offered in the picker.
    expect(rows.length).toBe(LOCALES.length - 1);
    for (const row of rows) expect(row.missing).toBe(0);
  });

  it("the fallback stays honest: an unknown string passes through", async () => {
    const { t } = await import("../src/shared/i18n");
    expect(t("A string no locale knows")).toBe("A string no locale knows");
  });
});

describe("browser language resolution", () => {
  it("resolves every registered language from the browser tag and its base", async () => {
    const { matchLocale, LOCALES: registry } = await import("../src/shared/i18n");
    for (const meta of registry) {
      expect(matchLocale(meta.tag), meta.tag).toBe(meta.id);
      expect(matchLocale(`${meta.tag}-XX`), `${meta.tag}-XX`).toBe(meta.id);
      const base = meta.tag.split("-")[0] ?? meta.tag;
      expect(matchLocale(base), base).toBe(meta.id);
    }
  });

  it("falls back to English for a language that is not shipped", async () => {
    const { matchLocale } = await import("../src/shared/i18n");
    // A Dutch or Japanese browser must get English — not a locale id with no
    // dictionary, which would label the page with a language it does not show.
    for (const tag of ["nl-NL", "pl-PL", "tr-TR", "ja-JP", "ko-KR", "xx"]) {
      expect(matchLocale(tag), tag).toBe("en");
    }
  });
});

/**
 * The README is where most people meet the project, and it is not built from the
 * code — so it drifts. It said "7 languages" and listed seven, months after हिन्दी
 * shipped: the app had it, the front page did not, and a reader had no way to know
 * which one to believe. These claims are all derivable, so they are checked.
 *
 * Unit and e2e counts are deliberately *not* checked: they change with every
 * commit, and a test that fails on an honest change gets deleted, not fixed.
 */
describe("README claims match the code", () => {
  const readme = readFileSync(join(here, "..", "README.md"), "utf8");

  it("announces the number of languages that are actually shipped", () => {
    expect(readme).toContain(`\`${LOCALES.length} languages\``);
  });

  it("names every shipped language in the completeness sentence", () => {
    const words = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
    expect(readme).toContain(`**${words[LOCALES.length]} languages are complete**`);
    // The native label is the name a speaker recognises.
    const sentence = readme.slice(readme.indexOf("languages are complete"), readme.indexOf("languages are complete") + 700);
    for (const locale of LOCALES) {
      expect(sentence, `${locale.id} missing from the README language list`).toContain(locale.label);
    }
  });

  it("quotes the real number of strings per language", () => {
    // The same set the audit checks coverage against: every literal the interface
    // asks for, plus the ones only reached at runtime.
    const count = new Set([...LITERALS, ...EXTRA]).size;
    expect(count).toBeGreaterThan(500);
    expect(readme).toContain(`each ${count} strings`);
  });
});
