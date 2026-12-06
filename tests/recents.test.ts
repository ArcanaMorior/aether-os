import { describe, expect, it } from "vitest";
import {
  forgetRecents,
  loadRecents,
  RECENTS_KEY,
  RECENTS_LIMIT,
  rememberIntent,
} from "../src/shell/recents";
import { MemoryStore, type KeyValueStore } from "../src/shared/storage";

describe("intent recents", () => {
  it("starts empty and returns nothing without a store", () => {
    expect(loadRecents(new MemoryStore())).toEqual([]);
    expect(loadRecents(null)).toEqual([]);
    expect(rememberIntent(null, { id: "a", input: "open files", title: "Open files" })).toHaveLength(
      1,
    );
  });

  it("keeps the newest first and caps the list", () => {
    const store = new MemoryStore();
    for (let i = 0; i < RECENTS_LIMIT + 3; i += 1) {
      rememberIntent(store, { id: `c${i}`, input: `intent ${i}`, title: `Intent ${i}` });
    }
    const recents = loadRecents(store);
    expect(recents).toHaveLength(RECENTS_LIMIT);
    expect(recents[0]?.input).toBe(`intent ${RECENTS_LIMIT + 2}`);
    expect(recents.at(-1)?.input).toBe(`intent 3`);
  });

  it("deduplicates by text and moves a replay to the front", () => {
    const store = new MemoryStore();
    rememberIntent(store, { id: "a", input: "theme light", title: "Switch theme" });
    rememberIntent(store, { id: "b", input: "open files", title: "Open files" });
    rememberIntent(store, { id: "a", input: "THEME LIGHT", title: "Switch theme" });
    const recents = loadRecents(store);
    expect(recents).toHaveLength(2);
    expect(recents[0]?.input).toBe("THEME LIGHT");
    expect(recents[1]?.input).toBe("open files");
  });

  it("ignores malformed or hostile stored data", () => {
    const store = new MemoryStore();
    for (const raw of ["{", "null", '{"a":1}', "[1,2,3]", '[{"id":1}]']) {
      store.write(RECENTS_KEY, raw);
      expect(loadRecents(store)).toEqual([]);
    }
    store.write(
      RECENTS_KEY,
      JSON.stringify([
        { id: "ok", input: "open notes", title: "Open Notes" },
        { id: "bad" },
        { id: "empty", input: "   ", title: "x" },
      ]),
    );
    expect(loadRecents(store)).toEqual([{ id: "ok", input: "open notes", title: "Open Notes" }]);
  });

  it("survives a storage that refuses writes and clears on demand", () => {
    const broken: KeyValueStore = {
      read: () => null,
      write: () => {
        throw new Error("quota");
      },
      remove: () => {
        throw new Error("quota");
      },
    };
    expect(() =>
      rememberIntent(broken, { id: "a", input: "open files", title: "Open files" }),
    ).not.toThrow();
    expect(() => forgetRecents(broken)).not.toThrow();

    const store = new MemoryStore();
    rememberIntent(store, { id: "a", input: "open files", title: "Open files" });
    forgetRecents(store);
    expect(loadRecents(store)).toEqual([]);
  });
});
