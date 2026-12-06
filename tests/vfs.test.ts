import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import {
  VirtualFileSystem,
  VfsError,
  basename,
  dirname,
  normalizePath,
} from "../src/kernel/vfs";

function makeFs(): VirtualFileSystem {
  return new VirtualFileSystem(new EventBus<KernelEventMap>());
}

describe("path helpers", () => {
  it("normalizes absolute and relative segments", () => {
    expect(normalizePath("/a//b/./c")).toBe("/a/b/c");
    expect(normalizePath("/a/b/../c")).toBe("/a/c");
    expect(normalizePath("notes/./x/")).toBe("/notes/x");
    expect(normalizePath("/")).toBe("/");
  });

  it("derives basename and dirname", () => {
    expect(basename("/notes/Welcome.md")).toBe("Welcome.md");
    expect(basename("/")).toBe("/");
    expect(dirname("/notes/Welcome.md")).toBe("/notes");
    expect(dirname("/notes")).toBe("/");
  });
});

describe("VirtualFileSystem", () => {
  it("creates, reads, updates and removes files", () => {
    const fs = makeFs();
    fs.mkdir("/notes");
    const file = fs.write("/notes/Hello.md", "# Hello");
    expect(fs.read("/notes/Hello.md")).toBe("# Hello");
    expect(fs.pathOf(file)).toBe("/notes/Hello.md");

    fs.write("/notes/Hello.md", "# Updated");
    expect(fs.read("/notes/Hello.md")).toBe("# Updated");
    expect(fs.list("/notes")).toHaveLength(1);

    const removed = fs.remove("/notes", { recursive: true });
    expect(removed).toBe(2);
    expect(fs.exists("/notes")).toBe(false);
    expect(fs.nodeCount).toBe(1);
  });

  it("rejects invalid operations with typed errors", () => {
    const fs = makeFs();
    fs.mkdir("/dir");
    fs.write("/dir/file", "x");

    expect(() => fs.read("/dir")).toThrowError(VfsError);
    expect(() => fs.mkdir("/dir/file")).toThrowError(/A file exists/);
    expect(() => fs.remove("/dir")).toThrowError(/not empty/);
    expect(() => fs.write("/missing/file", "x")).toThrowError(/Parent directory/);
    expect(() => fs.remove("/")).toThrowError(/root/);
    expect(() => fs.move("/dir", "/dir/inside")).toThrowError(/inside itself/);
  });

  it("moves nodes without changing their identity", () => {
    const fs = makeFs();
    fs.mkdir("/a");
    fs.mkdir("/b");
    const file = fs.write("/a/note.md", "body");
    fs.move("/a/note.md", "/b/note.md");
    expect(fs.read("/b/note.md")).toBe("body");
    expect(fs.stat("/a/note.md")).toBeNull();
    expect(fs.stat("/b/note.md")?.id).toBe(file.id);
  });

  it("returns sorted directories with folders first", () => {
    const fs = makeFs();
    fs.mkdir("/z");
    fs.write("/a.txt", "");
    fs.mkdir("/b");
    expect(fs.list("/").map((node) => node.name)).toEqual(["b", "z", "a.txt"]);
  });

  it("searches with fuzzy ranking", () => {
    const fs = makeFs();
    fs.write("/notes/Welcome.md", "", { createParents: true });
    fs.write("/notes/Field notes.md", "");
    const results = fs.search("welc");
    expect(results[0]?.path).toBe("/notes/Welcome.md");
  });

  it("removes the last file of a directory without touching the parent", () => {
    const fs = makeFs();
    fs.mkdir("/solo");
    fs.write("/solo/only.md", "x");
    fs.write("/solo/other.md", "y");
    fs.remove("/solo/other.md");
    expect(fs.list("/solo")).toHaveLength(1);
    fs.remove("/solo/only.md");
    expect(fs.list("/solo")).toHaveLength(0);
    expect(fs.stat("/solo")?.kind).toBe("dir");
    expect(fs.exists("/solo/only.md")).toBe(false);
  });

  it("round-trips a snapshot and rejects corrupted ones", () => {
    const fs = makeFs();
    fs.write("/notes/a.md", "alpha", { createParents: true });
    fs.write("/notes/b.md", "beta");
    const snapshot = fs.serialize();

    const clone = makeFs();
    clone.hydrate(snapshot);
    expect(clone.read("/notes/a.md")).toBe("alpha");
    expect(clone.nodeCount).toBe(fs.nodeCount);

    expect(() => clone.hydrate({ ...snapshot, version: 2 as 1 })).toThrow(/Unsupported/);
    expect(() =>
      clone.hydrate({ ...snapshot, nodes: snapshot.nodes.filter((node) => node.id !== "root") }),
    ).toThrow(/root/);
  });
});
