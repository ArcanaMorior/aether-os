import { describe, expect, it } from "vitest";
import {
  getThemePack,
  themeTokens,
  THEME_PACKS,
  THEME_TOKEN_KEYS,
} from "../src/design/theme";

describe("theme packs", () => {
  it("ships four packs with both appearances", () => {
    expect(THEME_PACKS.length).toBeGreaterThanOrEqual(4);
    for (const pack of THEME_PACKS) {
      expect(pack.dark, pack.id).toBeTypeOf("object");
      expect(pack.light, pack.id).toBeTypeOf("object");
      expect(pack.description.length).toBeGreaterThan(10);
    }
  });

  it("falls back to the first pack for unknown ids", () => {
    expect(getThemePack("missing").id).toBe(THEME_PACKS[0]?.id);
  });

  it("returns only public tokens and never mutates the pack", () => {
    const tokens = themeTokens("contrast", "dark");
    for (const key of Object.keys(tokens)) {
      expect(THEME_TOKEN_KEYS).toContain(key);
    }
    tokens["--bg"] = "#123456";
    expect(themeTokens("contrast", "dark")["--bg"]).not.toBe("#123456");
  });

  it("keeps Aether as the token baseline", () => {
    expect(themeTokens("aether", "dark")).toEqual({});
    expect(themeTokens("aether", "light")).toEqual({});
  });
});
