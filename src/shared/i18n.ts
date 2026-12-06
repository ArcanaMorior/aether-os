import { browserStore } from "./storage";

export type LocaleId = "en" | "it";
export type LocaleSetting = LocaleId | "system";

export const LOCALE_STORAGE_KEY = "aether.locale.v1";

/** Native names, so the selector is readable in every language. */
export const LOCALE_OPTIONS: ReadonlyArray<{ id: LocaleSetting; label: string }> = [
  { id: "system", label: "Automatic" },
  { id: "en", label: "English" },
  { id: "it", label: "Italiano" },
];

/**
 * Translations are keyed by the English source string. A missing entry falls
 * back to the source, so shipping a half-translated locale is safe. The
 * coverage test in tests/i18n.test.ts keeps the two in sync.
 *
 * Dictionaries are NOT imported statically: the entry bundle stays small and
 * a locale chunk is fetched only when that locale is resolved.
 */
const DICTIONARIES: Partial<Record<LocaleId, Record<string, string>>> = {
  en: {},
};

function isLocaleId(value: string): value is LocaleId {
  return value === "en" || value === "it";
}

function resolve(setting: LocaleSetting): LocaleId {
  if (setting !== "system") return setting;
  if (typeof navigator === "undefined") return "en";
  const language = (navigator.language || "").toLowerCase();
  const match = language.split("-")[0] ?? "";
  return isLocaleId(match) ? match : "en";
}

function readSetting(): LocaleSetting {
  const store = browserStore();
  const raw = store?.read(LOCALE_STORAGE_KEY);
  if (raw === "en" || raw === "it" || raw === "system") return raw;
  return "system";
}

let currentSetting: LocaleSetting = readSetting();
let current: LocaleId = resolve(currentSetting);

/** Adds or replaces a locale table. Used by the loader and by tests. */
export function registerTranslations(
  locale: LocaleId,
  table: Record<string, string>,
): void {
  DICTIONARIES[locale] = table;
}

/**
 * Fetches the chunk for the resolved locale. Call once before the shell is
 * built; `t()` stays synchronous everywhere else.
 */
export async function loadTranslations(): Promise<void> {
  if (current === "it" && !DICTIONARIES.it) {
    const module = await import("@/locales/it");
    registerTranslations("it", module.it);
  }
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

/** Applies the locale to <html lang>; safe to call on every boot. */
export function applyDocumentLocale(): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = current;
  }
}

export function setLocaleSetting(next: LocaleSetting): void {
  currentSetting = next;
  current = resolve(next);
  browserStore()?.write(LOCALE_STORAGE_KEY, next);
  applyDocumentLocale();
}

/** Restores the locale after tests mutate it. */
export function resetLocaleForTests(): void {
  currentSetting = readSetting();
  current = resolve(currentSetting);
}

type Params = Record<string, string | number>;

/** Translate an English source string; unknown strings pass through. */
export function t(source: string, params?: Params): string {
  const template = DICTIONARIES[current]?.[source] ?? source;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

/** Exposed for the coverage test. */
export function translationsFor(locale: LocaleId): Readonly<Record<string, string>> {
  return DICTIONARIES[locale] ?? {};
}

export function localeDateLocale(): string {
  return current === "it" ? "it-IT" : "en-GB";
}
