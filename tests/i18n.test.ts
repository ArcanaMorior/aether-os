import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getLocale,
  registerTranslations,
  LOCALE_STORAGE_KEY,
  resetLocaleForTests,
  resolveLocale,
  setLocaleSetting,
  t,
  translationsFor,
} from "../src/shared/i18n";
import { MemoryStore } from "../src/shared/storage";
import { it as italian } from "../src/locales/it";

describe("i18n", () => {
  beforeEach(() => {
    registerTranslations("it", italian);
    setLocaleSetting("en");
  });

  afterEach(() => {
    setLocaleSetting("en");
  });

  it("passes unknown strings through in English", () => {
    expect(t("Open files")).toBe("Open files");
    expect(getLocale()).toBe("en");
  });

  it("translates and interpolates the Italian dictionary", () => {
    setLocaleSetting("it");
    expect(getLocale()).toBe("it");
    expect(t("Open notes")).toBe("Apri Notes");
    expect(t("Deleted {title}", { title: "Log" })).toBe("Eliminata Log");
    expect(t("{count} words", { count: 12 })).toBe("12 parole");
  });

  it("leaves an unknown placeholder untouched instead of printing undefined", () => {
    setLocaleSetting("it");
    expect(t("Open {name}")).toBe("Apri {name}");
  });

  it("falls back to the source for strings a locale does not cover", () => {
    setLocaleSetting("it");
    expect(t("This string is deliberately absent from the dictionary")).toBe(
      "This string is deliberately absent from the dictionary",
    );
  });

  it("keeps placeholders consistent between key and translation", () => {
    for (const [source, translation] of Object.entries(translationsFor("it"))) {
      const placeholders = (text: string) =>
        [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(placeholders(translation), `placeholders of "${source}"`).toEqual(
        placeholders(source),
      );
      expect(translation.trim().length, `empty translation for "${source}"`).toBeGreaterThan(0);
    }
  });

  it("resolves the automatic setting without touching the stored choice", () => {
    expect(["en", "it"]).toContain(resolveLocale("system"));
    expect(resolveLocale("it")).toBe("it");
  });

  it("persists the choice and restores it", () => {
    const store = new MemoryStore();
    store.write(LOCALE_STORAGE_KEY, "it");
    const read = (): string | null => store.read(LOCALE_STORAGE_KEY);
    const original = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: read,
        setItem: (key: string, value: string) => store.write(key, value),
        removeItem: () => undefined,
      },
      configurable: true,
    });
    try {
      resetLocaleForTests();
      expect(getLocale()).toBe("it");
    } finally {
      Object.defineProperty(globalThis, "localStorage", { value: original, configurable: true });
    }
  });
});
