import { describe, expect, it } from "vitest";
import { fuzzyBest, fuzzyMatch } from "../src/shared/fuzzy";

describe("fuzzyMatch", () => {
  it("ranks exact and prefix matches above scattered ones", () => {
    const exact = fuzzyMatch("notes", "notes")?.score ?? 0;
    const prefix = fuzzyMatch("not", "notes")?.score ?? 0;
    const scattered = fuzzyMatch("nts", "notes")?.score ?? 0;
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(scattered);
  });

  it("prefers word-boundary hits", () => {
    const boundary = fuzzyMatch("con", "context")?.score ?? 0;
    const middle = fuzzyMatch("tex", "context")?.score ?? 0;
    expect(boundary).toBeGreaterThan(middle);
  });

  it("returns highlight indices for direct matches", () => {
    const match = fuzzyMatch("files", "Open files");
    expect(match?.indices).toEqual([5, 6, 7, 8, 9]);
  });

  it("returns null when characters are missing", () => {
    expect(fuzzyMatch("xyz", "notes")).toBeNull();
    expect(fuzzyMatch("toolongquery", "notes")).toBeNull();
  });

  it("discounts keyword matches", () => {
    const label = fuzzyMatch("theme", "Appearance");
    const keyword = fuzzyBest("theme", "Appearance", ["theme"]);
    expect(label).toBeNull();
    expect(keyword).not.toBeNull();
  });
});
