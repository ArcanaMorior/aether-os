import { describe, expect, it } from "vitest";
import { applyTransform, parseTransform } from "../src/kernel/pipe-ops";

const run = (source: string, value: string): string | null => {
  const parsed = parseTransform(source);
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  return applyTransform(parsed.ops, value);
};

describe("pipe operators", () => {
  it("passes everything through with no source", () => {
    expect(run("", "hello")).toBe("hello");
    expect(run("   ", "keep  spaces ")).toBe("keep  spaces ");
  });

  it("rewrites whole text", () => {
    expect(run("trim", "  hi  ")).toBe("hi");
    expect(run("upper", "quiet")).toBe("QUIET");
    expect(run("lower", "LOUD")).toBe("loud");
  });

  it("slices lines from either end", () => {
    const doc = "one\ntwo\nthree\nfour";
    expect(run("first:2", doc)).toBe("one\ntwo");
    expect(run("last:2", doc)).toBe("three\nfour");
    expect(run("first:99", doc)).toBe(doc);
  });

  it("filters lines case-insensitively and can invert", () => {
    const doc = "# Note\nTODO: write\nDONE: ship\ntodo: test";
    expect(run("grep:todo", doc)).toBe("TODO: write\ntodo: test");
    expect(run("drop:todo", doc)).toBe("# Note\nDONE: ship");
  });

  it("drops the envelope when nothing survives the filter", () => {
    expect(run("grep:missing", "nothing here")).toBeNull();
  });

  it("caps characters with head", () => {
    expect(run("head:4", "abcdefgh")).toBe("abcd");
  });

  it("chains operators left to right", () => {
    const doc = "Ship it\nTODO: later\nTODO: now";
    expect(run("grep:todo | upper", doc)).toBe("TODO: LATER\nTODO: NOW");
    expect(run("grep:todo | first:1 | lower", doc)).toBe("todo: later");
  });

  it("rejects an invalid chain whole instead of running half of it", () => {
    const cases = [
      "first", // no count
      "first:0",
      "first:abc",
      "grep", // no needle
      "nope",
      "upper:1",
      "first:2 | | last:1",
      "head:-3",
    ];
    for (const source of cases) {
      expect(parseTransform(source).ok, source).toBe(false);
    }
    const tooMany = Array.from({ length: 9 }, () => "trim").join(" | ");
    expect(parseTransform(tooMany).ok).toBe(false);
    expect(parseTransform("a".repeat(201)).ok).toBe(false);
  });

  it("normalises the source it stores", () => {
    const parsed = parseTransform("  first:2|grep:todo  ");
    expect(parsed.ok && parsed.source).toBe("first:2 | grep:todo");
  });
});
