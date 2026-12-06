import { describe, expect, it } from "vitest";
import { merge3, orderSides } from "../src/kernel/merge";

const labels = { local: "a1", remote: "b2", base: "base" };

describe("three-way merge", () => {
  it("takes the fast path when both sides agree", () => {
    expect(merge3("x", "same", "same")).toEqual({ text: "same", clean: true, conflicts: 0 });
  });

  it("merges disjoint edits without a conflict", () => {
    const base = "# Title\n\nintro\n\nbody\n\nend";
    const local = "# Title\n\nintro edited\n\nbody\n\nend";
    const remote = "# Title\n\nintro\n\nbody\n\nend edited";
    const result = merge3(base, local, remote, labels);
    expect(result.clean).toBe(true);
    expect(result.conflicts).toBe(0);
    expect(result.text).toContain("intro edited");
    expect(result.text).toContain("end edited");
  });

  it("keeps the same edit once when both sides made it", () => {
    const base = "one\ntwo\nthree";
    const same = "one\nTWO\nthree";
    const result = merge3(base, same, same, labels);
    expect(result.clean).toBe(true);
    expect(result.text).toBe("one\nTWO\nthree");
  });

  it("marks overlapping edits instead of dropping one", () => {
    const base = "one\ntwo\nthree";
    const result = merge3(base, "one\nlocal\nthree", "one\nremote\nthree", labels);
    expect(result.clean).toBe(false);
    expect(result.conflicts).toBe(1);
    expect(result.text).toContain("<<<<<<< a1");
    expect(result.text).toContain("local");
    expect(result.text).toContain("||||||| base");
    expect(result.text).toContain("=======");
    expect(result.text).toContain("remote");
    expect(result.text).toContain(">>>>>>> b2");
    // Nothing is lost: the original line survives in the base section.
    expect(result.text).toContain("two");
  });

  it("handles pure additions on both sides", () => {
    const base = "head\n\ntail";
    const local = "head\n\nlocal add\n\ntail";
    const remote = "head\n\nremote add\n\ntail";
    const result = merge3(base, local, remote, labels);
    expect(result.text).toContain("local add");
    expect(result.text).toContain("remote add");
  });

  it("normalises CRLF to LF instead of doubling every line", () => {
    const result = merge3("a\r\nb", "a\r\nb\r\nc", "a\r\nB");
    expect(result.text).not.toContain("\r");
    expect(result.text).toContain("c");
    expect(result.text).toContain("B");
  });

  it("is deterministic and symmetric for the same canonical order", () => {
    const base = "1\n2\n3";
    const left = "1\nleft\n3";
    const right = "1\nright\n3";
    const forward = merge3(base, left, right, labels);
    const backward = merge3(base, right, left, {
      local: labels.remote,
      remote: labels.local,
      base: "base",
    });
    expect(forward.text).not.toBe(backward.text); // side order is part of the result
    // But the same call twice, and both sessions calling with the ordered sides,
    // produce byte-identical text.
    expect(merge3(base, left, right, labels).text).toBe(forward.text);
    const a = orderSides("sess_a", left, "sess_b", right);
    const b = orderSides("sess_b", right, "sess_a", left);
    expect(a.local).toBe(b.local);
    expect(a.remote).toBe(b.remote);
    expect(merge3(base, a.local, a.remote, a.labels).text).toBe(
      merge3(base, b.local, b.remote, b.labels).text,
    );
  });

  it("refuses to build a giant table and says so", () => {
    const huge = Array.from({ length: 1_500 }, (_, i) => `line ${i}`).join("\n");
    const local = `${huge}\nlocal tail`;
    const remote = `${huge}\nremote tail`;
    const result = merge3(huge, local, remote, labels);
    expect(result.oversize).toBe(true);
    expect(result.clean).toBe(false);
    expect(result.text).toContain("<<<<<<< a1");
    expect(result.text).toContain(">>>>>>> b2");
  });

  it("merges a one-line edit in a long note without a giant table", () => {
    const long = Array.from({ length: 900 }, (_, i) => `line ${i}`).join("\n");
    const local = long.replace("line 5", "line 5 edited locally");
    const remote = long.replace("line 800", "line 800 edited remotely");
    const result = merge3(long, local, remote, labels);
    expect(result.oversize).toBeUndefined();
    expect(result.clean).toBe(true);
    expect(result.text).toContain("line 5 edited locally");
    expect(result.text).toContain("line 800 edited remotely");
  });
});
