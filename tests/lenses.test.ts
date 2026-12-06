import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { LENSES_PATH, LensBook } from "../src/kernel/lenses";
import { Kernel } from "../src/kernel/kernel";
import { VirtualFileSystem } from "../src/kernel/vfs";

const fs = () => new VirtualFileSystem(new EventBus<KernelEventMap>());

describe("lenses", () => {
  it("pins a query, persists it and reloads it", () => {
    const vfs = fs();
    const book = new LensBook(vfs);
    const saved = book.save({ query: "tag:#oggi state:open" });
    expect(typeof saved).not.toBe("string");
    if (typeof saved === "string") return;
    expect(saved.name).toBe("tag:#oggi state:open");
    expect(vfs.exists(LENSES_PATH)).toBe(true);

    const reloaded = new LensBook(vfs);
    reloaded.load();
    expect(reloaded.list().map((lens) => lens.query)).toEqual(["tag:#oggi state:open"]);
  });

  it("refuses an empty query and caps the list", () => {
    const book = new LensBook(fs());
    expect(book.save({ query: "   " })).toBe("A lens needs a query.");
    for (let i = 0; i < 12; i += 1) {
      expect(typeof book.save({ query: `tag:t${i}` })).not.toBe("string");
    }
    expect(book.save({ query: "tag:another" })).toContain("At most 12 lenses");
  });

  it("updates a lens with the same name instead of duplicating it", () => {
    const book = new LensBook(fs());
    const first = book.save({ name: "Oggi", query: "tag:#oggi" });
    if (typeof first === "string") throw new Error(first);
    const second = book.save({ name: "Oggi", query: "tag:#oggi state:open", kind: "count" });
    if (typeof second === "string") throw new Error(second);
    expect(second.id).toBe(first.id);
    expect(book.list()).toHaveLength(1);
    expect(book.list()[0]?.kind).toBe("count");
  });

  it("ignores a corrupt file instead of failing", () => {
    const vfs = fs();
    vfs.write(LENSES_PATH, "{ nope", { createParents: true });
    const book = new LensBook(vfs);
    book.load();
    expect(book.list()).toEqual([]);
  });
});

describe("a lens answers from the index", () => {
  it("returns the files a pinned query matches", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Oggi.md", "- [ ] tetto #oggi\n", { createParents: true });
    kernel.fs.write("/notes/Altro.md", "- [x] fatto #casa\n", { createParents: true });
    kernel.index.rebuild();

    const lens = kernel.lenses.save({ query: "tag:oggi", name: "Oggi" });
    if (typeof lens === "string") throw new Error(lens);
    const hits = kernel.lensResults(lens).map((hit) => hit.path);
    expect(hits).toContain("/notes/Oggi.md");
    // The seeded welcome note teaches the same tag, so it is a legitimate hit.
    expect(hits).not.toContain("/notes/Altro.md");

    const count = kernel.lenses.save({ query: "tag:casa", name: "Casa", kind: "count" });
    if (typeof count === "string") throw new Error(count);
    expect(kernel.lensResults(count).length).toBe(1);
  });
});
