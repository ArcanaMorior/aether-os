import { browserStore } from "./storage";

/**
 * Languages, and the promise that comes with picking one.
 *
 * The rule of this file: **a language is offered only when it is complete.**
 * Every string the interface asks for must have an entry, so nobody picks a
 * language and then reads half a sentence in English. `npm run i18n:audit`
 * proves it per locale, and `tests/i18n-integrity.test.ts` fails the build when
 * it stops being true.
 *
 * Three things are handled here rather than in the dictionaries, because the
 * platform already knows them and a hand-written table would be wrong:
 *
 * - **Plurals** — `Intl.PluralRules` picks the category (`one`, `few`, `many`,
 *   `other`…), which differs per language: Polish has four, Arabic six, Japanese
 *   one. A dictionary entry can add `"…|one"`, `"…|few"`; the base key is the
 *   fallback, so a language only writes the forms it needs.
 * - **Dates and numbers** — `Intl.DateTimeFormat` with the locale's own tag.
 * - **Direction** — Arabic and Hebrew are `rtl`, and `<html dir>` plus one
 *   stylesheet is how the whole frame follows.
 */

export type LocaleId =
  | "en"
  | "it"
  | "es"
  | "fr"
  | "de"
  | "pt-BR"
  | "nl"
  | "pl"
  | "ru"
  | "tr"
  | "zh-Hans"
  | "hi";

export type LocaleSetting = LocaleId | "system";

export const LOCALE_STORAGE_KEY = "aether.locale.v1";

export interface LocaleMeta {
  id: LocaleId;
  /** The endonym: the name in its own script, so the list is readable to its reader. */
  label: string;
  /** The English name, for someone who cannot read the endonym yet. */
  english: string;
  /** BCP-47 tag for `Intl`: dates, numbers, plural rules. */
  tag: string;
  /** Right-to-left script. */
  rtl?: boolean;
  /**
   * True when a native speaker has read the whole table. `false` means complete
   * but machine-drafted: nothing falls back to English, and the wording still
   * deserves a second pair of eyes. The audit prints this column.
   */
  reviewed: boolean;
}

/**
 * The registry. Adding a language is: a chunk in `src/locales/`, one row here,
 * one loader line below, then `npm run i18n:audit` until it reports 100%.
 */
export const LOCALES: ReadonlyArray<LocaleMeta> = [
  { id: "en", label: "English", english: "English", tag: "en", reviewed: true },
  { id: "it", label: "Italiano", english: "Italian", tag: "it", reviewed: true },
  { id: "es", label: "Español", english: "Spanish", tag: "es", reviewed: false },
  { id: "fr", label: "Français", english: "French", tag: "fr", reviewed: false },
  { id: "de", label: "Deutsch", english: "German", tag: "de", reviewed: false },
  { id: "ru", label: "Русский", english: "Russian", tag: "ru", reviewed: false },
  { id: "zh-Hans", label: "简体中文", english: "Chinese (Simplified)", tag: "zh-Hans", reviewed: false },
  { id: "hi", label: "हिन्दी", english: "Hindi", tag: "hi", reviewed: false },
];

/** Native names in the selector; "Automatic" is the only translated row. */
export const LOCALE_OPTIONS: ReadonlyArray<{ id: LocaleSetting; label: string; english: string }> = [
  { id: "system", label: "Automatic", english: "Automatic" },
  ...LOCALES.map((locale) => ({ id: locale.id, label: locale.label, english: locale.english })),
];

const BY_ID = new Map<LocaleId, LocaleMeta>(LOCALES.map((locale) => [locale.id, locale]));

export function localeMeta(id: LocaleId): LocaleMeta {
  return BY_ID.get(id) ?? (BY_ID.get("en") as LocaleMeta);
}

const LOADERS: Partial<Record<LocaleId, () => Promise<Record<string, string>>>> = {
  it: () => import("@/locales/it").then((module) => module.it),
  es: () => import("@/locales/es").then((module) => module.es),
  fr: () => import("@/locales/fr").then((module) => module.fr),
  de: () => import("@/locales/de").then((module) => module.de),
  ru: () => import("@/locales/ru").then((module) => module.ru),
  "zh-Hans": () => import("@/locales/zh-Hans").then((module) => module.zhHans),
  hi: () => import("@/locales/hi").then((module) => module.hi),
};

/** Whether a language has a chunk to fetch. The audit requires it for all. */
export function hasLoader(locale: LocaleId): boolean {
  return locale === "en" || LOADERS[locale] !== undefined;
}

const DICTIONARIES: Partial<Record<LocaleId, Record<string, string>>> = { en: {} };

/**
 * Browser language → registered locale. Derived from `LOCALES` on purpose: a
 * hand-written map drifts, and it did — it knew languages that are not shipped
 * (a Dutch browser was told the locale was `nl` while the dictionary was English)
 * and forgot one that is (`hi` resolved to English).
 */
const BASE_TAGS = new Map<string, LocaleId>();
for (const locale of LOCALES) {
  const base = locale.tag.split("-")[0]?.toLowerCase();
  if (base && !BASE_TAGS.has(base)) BASE_TAGS.set(base, locale.id);
}


export function isLocaleId(value: string): value is LocaleId {
  return BY_ID.has(value as LocaleId);
}

/** Exact tag first (`pt-BR`), then the base language (`pt`), then English. */
export function matchLocale(tag: string): LocaleId {
  const normalized = tag.trim();
  if (!normalized) return "en";
  const exact = LOCALES.find((locale) => locale.tag.toLowerCase() === normalized.toLowerCase());
  if (exact) return exact.id;
  const base = normalized.split("-")[0]?.toLowerCase() ?? "";
  return BASE_TAGS.get(base) ?? "en";
}

function resolve(setting: LocaleSetting): LocaleId {
  if (setting !== "system") return setting;
  if (typeof navigator === "undefined") return "en";
  return matchLocale(navigator.language || "en");
}

function readSetting(): LocaleSetting {
  const store = browserStore();
  const raw = store?.read(LOCALE_STORAGE_KEY);
  if (raw === "system") return raw;
  if (raw && isLocaleId(raw)) return raw;
  return "system";
}

let currentSetting: LocaleSetting = readSetting();
let current: LocaleId = resolve(currentSetting);
const pluralRules = new Map<LocaleId, Intl.PluralRules>();

/** Adds or replaces a locale table. Used by the loader and by tests. */
export function registerTranslations(locale: LocaleId, table: Record<string, string>): void {
  DICTIONARIES[locale] = table;
}

/**
 * Fetches the chunk for the resolved locale. Call once before the shell is built
 * and again after a change; `t()` stays synchronous everywhere else.
 */
export async function loadTranslations(setting: LocaleSetting = currentSetting): Promise<void> {
  const locale = resolve(setting);
  const loader = LOADERS[locale];
  if (!loader || DICTIONARIES[locale]) return;
  registerTranslations(locale, await loader());
}

export function getLocale(): LocaleId {
  return current;
}

/** What a given setting would resolve to, without applying it. */
export function resolveLocale(setting: LocaleSetting): LocaleId {
  return resolve(setting);
}

export function getLocaleSetting(): LocaleSetting {
  return currentSetting;
}

/** Applies language and direction to <html>; safe to call on every boot. */
export function applyDocumentLocale(): void {
  if (typeof document === "undefined") return;
  const meta = localeMeta(current);
  document.documentElement.lang = meta.tag;
  document.documentElement.dir = meta.rtl ? "rtl" : "ltr";
}

export function setLocaleSetting(next: LocaleSetting): void {
  currentSetting = next;
  current = resolve(next);
  pluralRules.clear();
  browserStore()?.write(LOCALE_STORAGE_KEY, next);
  applyDocumentLocale();
}

/** Restores the locale after tests mutate it. */
export function resetLocaleForTests(): void {
  currentSetting = readSetting();
  current = resolve(currentSetting);
}

type Params = Record<string, string | number>;

function rulesFor(locale: LocaleId): Intl.PluralRules {
  let rules = pluralRules.get(locale);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(localeMeta(locale).tag);
    } catch {
      rules = new Intl.PluralRules("en");
    }
    pluralRules.set(locale, rules);
  }
  return rules;
}

/**
 * The plural category a count falls into for the current language, or null when
 * the params carry no count. Exposed so the audit can check that the forms a
 * language requires are actually there.
 */
export function pluralCategory(count: number): string | null {
  try {
    return rulesFor(current).select(count);
  } catch {
    return null;
  }
}

/**
 * Translate an English source string; unknown strings pass through.
 *
 * With a `count`, the category-specific entry (`"…|few"`) wins for languages that
 * have more than two forms; the base key is the fallback, which is why a locale
 * never has to repeat itself.
 */
export function t(source: string, params?: Params): string {
  const table = DICTIONARIES[current];
  let template = source;
  if (table) {
    if (params && typeof params.count === "number") {
      const category = pluralCategory(params.count);
      const specific = category ? table[`${source}|${category}`] : undefined;
      template = specific ?? table[source] ?? source;
    } else {
      template = table[source] ?? source;
    }
  }
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

/** Exposed for the coverage and integrity tests. */
export function translationsFor(locale: LocaleId): Readonly<Record<string, string>> {
  return DICTIONARIES[locale] ?? {};
}

/** The tag `Intl` should use for dates, numbers and times. */
export function localeDateLocale(): string {
  return localeMeta(current).tag;
}
