import { describe, expect, it } from "vitest";
import { MAX_SURFACE_NODES, describeSurface, validateSurface } from "../src/kernel/surface";

describe("surface protocol", () => {
  it("accepts the node vocabulary and clips long text", () => {
    const result = validateSurface({
      type: "column",
      children: [
        { type: "text", text: "x".repeat(5_000), tone: "accent" },
        { type: "list", items: [{ text: "a", detail: "b", action: "open" }] },
        { type: "button", label: "Rescan", action: "rescan" },
        { type: "divider" },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.node.type).toBe("column");
    const text = (result.node as { children: Array<{ text?: string }> }).children[0];
    expect((text?.text ?? "").length).toBeLessThanOrEqual(2_000);
    expect(describeSurface(result.node)).toBe("column(4)");
  });

  it("rejects unknown node types", () => {
    expect(validateSurface({ type: "script", text: "alert(1)" })).toEqual({
      ok: false,
      error: 'Unknown surface node "script".',
    });
    expect(validateSurface("nope").ok).toBe(false);
  });

  it("rejects a node without an action where one is required", () => {
    expect(validateSurface({ type: "button", label: "x" }).ok).toBe(false);
    expect(validateSurface({ type: "field", label: "x" }).ok).toBe(false);
  });

  it("caps the tree instead of trusting its size", () => {
    const big = { type: "column", children: Array.from({ length: MAX_SURFACE_NODES + 5 }, () => ({ type: "divider" })) };
    expect(validateSurface(big).ok).toBe(false);
  });

  it("caps depth", () => {
    let node: Record<string, unknown> = { type: "text", text: "deep" };
    for (let i = 0; i < 15; i += 1) node = { type: "column", children: [node] };
    expect(validateSurface(node).ok).toBe(false);
  });
});
