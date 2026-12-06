import { describe, expect, it } from "vitest";
import {
  WINDOW_CHARS,
  needsRecenter,
  spliceWindow,
  toDocumentOffset,
  toWindowOffset,
  windowFor,
} from "../src/shared/window";

describe("windowed editing", () => {
  it("shows the whole document while it is small enough", () => {
    expect(windowFor(1_000, 500)).toEqual({ start: 0, end: 1_000 });
    expect(windowFor(1_000, 999, 50_000)).toEqual({ start: 0, end: 1_000 });
  });

  it("centres the window on the caret and stays inside the document", () => {
    const length = 1_000_000;
    const middle = windowFor(length, 500_000);
    expect(middle.end - middle.start).toBe(WINDOW_CHARS);
    expect(middle.start).toBeLessThan(500_000);
    expect(middle.end).toBeGreaterThan(500_000);

    const atStart = windowFor(length, 0);
    expect(atStart.start).toBe(0);
    const atEnd = windowFor(length, length);
    expect(atEnd.end).toBe(length);
  });

  it("asks to recentre only near an edge", () => {
    const window = { start: 10_000, end: 70_000 };
    expect(needsRecenter(window, 10_500)).toBe(true);
    expect(needsRecenter(window, 69_800)).toBe(true);
    expect(needsRecenter(window, 40_000)).toBe(false);
  });

  it("splices an edit back into the document without touching the rest", () => {
    const doc = "a".repeat(100_000);
    const window = windowFor(doc.length, 50_000);
    const slice = doc.slice(window.start, window.end).replace(/^a/, "b");
    const result = spliceWindow(doc, window, slice);
    expect(result.doc.length).toBe(doc.length);
    expect(result.doc[window.start]).toBe("b");
    expect(result.doc.slice(window.start + 1)).toBe(doc.slice(window.start + 1));
    // The window did not move under the caret.
    expect(result.start).toBe(window.start);
  });

  it("grows the document and the window when the slice grows", () => {
    const doc = "line\n".repeat(20_000);
    const window = windowFor(doc.length, 0);
    const result = spliceWindow(doc, window, `extra\n${doc.slice(window.start, window.end)}`);
    expect(result.doc.length).toBe(doc.length + 6);
    expect(result.doc.startsWith("extra\n")).toBe(true);
    expect(result.end - result.start).toBe(window.end - window.start + 6);
  });

  it("maps offsets in both directions", () => {
    const window = { start: 10_000, end: 70_000 };
    expect(toDocumentOffset(window, 5)).toBe(10_005);
    expect(toWindowOffset(window, 10_005)).toBe(5);
    expect(toWindowOffset(window, 0)).toBe(0);
    expect(toWindowOffset(window, 999_999)).toBe(60_000);
  });
});
