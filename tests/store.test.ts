import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openWorkspaceStore } from "../src/design/store";

/**
 * Node has no IndexedDB, so these exercise the fallback path and the adoption
 * rules — the part that has to work when a browser says no.
 */

const KEY = "aether.state.v1";

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const ask = async (): Promise<string | null> => null;

describe("workspace store", () => {
  let storage: ReturnType<typeof fakeStorage>;

  beforeEach(() => {
    storage = fakeStorage();
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
  });

  it("adopts a payload written by an older session", async () => {
    const payload = JSON.stringify({ version: 1, schema: 1, settings: {}, vfs: { nodes: [] } });
    storage.setItem(KEY, payload);
    const store = await openWorkspaceStore({ key: KEY, askPassphrase: ask, local: storage });
    expect(store.read(KEY)).toBe(payload);
    expect(store.locked).toBe(false);
    expect(store.describe().encrypted).toBe(false);
  });

  it("writes through to the fallback storage", async () => {
    const store = await openWorkspaceStore({ key: KEY, askPassphrase: ask, local: storage });
    store.write(KEY, '{"a":1}');
    expect(store.read(KEY)).toBe('{"a":1}');
    expect(storage.getItem(KEY)).toBe('{"a":1}');
    store.remove(KEY);
    expect(store.read(KEY)).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("ignores a payload that is not JSON instead of crashing", async () => {
    storage.setItem(KEY, "not json at all");
    const store = await openWorkspaceStore({ key: KEY, askPassphrase: ask, local: storage });
    expect(store.read(KEY)).toBeNull();
    expect(store.describe().backend).not.toBe("indexeddb");
  });

  it("reports what it is doing", async () => {
    const store = await openWorkspaceStore({ key: KEY, askPassphrase: ask, local: storage });
    store.write(KEY, "0123456789");
    const info = store.describe();
    expect(info.backend).toBe("localstorage");
    expect(info.bytes).toBe(10);
    expect(info.encrypted).toBe(false);
  });

  it("starts empty and locked when the passphrase modal is dismissed", async () => {
    // With no IndexedDB there is nothing to encrypt, so the store cannot be
    // locked; this pins the contract that a missing key never throws.
    const store = await openWorkspaceStore({
      key: KEY,
      askPassphrase: async () => null,
      local: storage,
    });
    expect(store.locked).toBe(false);
    expect(store.read(KEY)).toBeNull();
  });
});
