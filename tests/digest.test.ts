import { describe, expect, it } from "vitest";
import {
  DIGEST_DEFAULTS,
  groupByFile,
  replaceLine,
  scanWorkspace,
  taskState,
  toggleTask,
} from "../src/kernel/digest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { VirtualFileSystem } from "../src/kernel/vfs";

function workspace(): VirtualFileSystem {
  const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
  fs.write("/notes/plan.md", "- [ ] write the report\n- [x] ship it\nnot a task", { createParents: true });
  fs.write("/notes/other.md", "TODO: review the spec\n- [ ] TODO: tick me", { createParents: true });
  fs.write("/system/manifest.md", "# system\n- [ ] internal task", { createParents: true });
  return fs;
}

describe("digest: task markers", () => {
  it("recognises markdown bullets and numbered tasks", () => {
    expect(taskState("- [ ] open")).toEqual({ done: false });
    expect(taskState("- [x] done")).toEqual({ done: true });
    expect(taskState("  * [X] upper")).toEqual({ done: true });
    expect(taskState("1. [ ] numbered")).toEqual({ done: false });
    expect(taskState("plain text")).toBeNull();
    // A marker is a marker even without a space after it.
    expect(taskState("- [ ]no-space")).toEqual({ done: false });
  });

  it("toggles without touching the rest of the line", () => {
    expect(toggleTask("- [ ] keep the tail")).toBe("- [x] keep the tail");
    expect(toggleTask("- [x] keep the tail")).toBe("- [ ] keep the tail");
    expect(toggleTask("* [X] upper")).toBe("* [ ] upper");
    expect(toggleTask("nothing to do")).toBeNull();
  });

  it("replaces one line and leaves the document byte-identical elsewhere", () => {
    const content = "a\n- [ ] b\nc";
    expect(replaceLine(content, 1, "- [x] b")).toBe("a\n- [x] b\nc");
    expect(replaceLine(content, 9, "x")).toBeNull();
  });
});

describe("digest: scanning", () => {
  it("collects every matching line with its path and index", () => {
    const fs = workspace();
    const lines = scanWorkspace(fs, { pattern: "todo" });
    expect(lines.map((line) => `${line.path}:${line.index}`)).toEqual([
      "/notes/other.md:0",
      "/notes/other.md:1",
    ]);
    // A prose mention is listed but not tickable; the task line is.
    expect(lines[0]?.tickable).toBe(false);
    expect(lines[1]?.tickable).toBe(true);
    expect(lines[1]?.done).toBe(false);
  });

  it("skips directories it is told to skip", () => {
    const fs = workspace();
    const all = scanWorkspace(fs, { pattern: "task" });
    expect(all.some((line) => line.path.startsWith("/system"))).toBe(true);
    const filtered = scanWorkspace(fs, { pattern: "task", skip: ["/system"] });
    expect(filtered.some((line) => line.path.startsWith("/system"))).toBe(false);
    expect(filtered.map((line) => line.path)).toContain("/notes/plan.md");
  });

  it("returns tickable lines when the pattern is empty", () => {
    const fs = workspace();
    const lines = scanWorkspace(fs, { pattern: "" });
    expect(lines.every((line) => line.tickable)).toBe(true);
    expect(lines).toHaveLength(4);
  });

  it("honours the line cap", () => {
    const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
    const rows = Array.from({ length: 30 }, (_, i) => `- [ ] task ${i}`).join("\n");
    fs.write("/notes/many.md", rows, { createParents: true });
    const lines = scanWorkspace(fs, { pattern: "task", maxLines: 5 });
    expect(lines).toHaveLength(5);
  });

  it("ignores oversized files", () => {
    const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
    fs.write("/notes/big.md", `- [ ] ${"x".repeat(DIGEST_DEFAULTS.maxFileBytes + 10)}`, { createParents: true });
    expect(scanWorkspace(fs, { pattern: "task" })).toEqual([]);
  });

  it("groups by file, keeping scan order", () => {
    const fs = workspace();
    const groups = groupByFile(scanWorkspace(fs, { pattern: "task" }));
    expect(groups.map((group) => group.path)).toEqual(["/notes/plan.md", "/system/manifest.md"]);
    expect(groups[0]?.lines).toHaveLength(1);
  });
});
