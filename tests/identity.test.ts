import { describe, expect, it } from "vitest";
import { defaultDeviceName, loadIdentity, saveIdentity } from "../src/kernel/identity";
import { MemoryStore } from "../src/shared/storage";

describe("device identity", () => {
  it("creates one on first run and keeps it afterwards", () => {
    const store = new MemoryStore();
    const first = loadIdentity(store);
    expect(first.id.length).toBeGreaterThan(3);
    expect(first.name).toBe(defaultDeviceName(first.id));

    const second = loadIdentity(store);
    expect(second).toEqual(first);
  });

  it("survives a corrupt value without breaking the boot", () => {
    const store = new MemoryStore();
    store.write("aether.identity.v1", "{ not json");
    const identity = loadIdentity(store);
    expect(identity.id.length).toBeGreaterThan(3);
    expect(JSON.parse(store.read("aether.identity.v1") ?? "{}").id).toBe(identity.id);
  });

  it("renames without losing the id or the creation date", () => {
    const store = new MemoryStore();
    const original = loadIdentity(store);
    const renamed = saveIdentity(store, { name: "  Officina  " });
    expect(renamed.id).toBe(original.id);
    expect(renamed.createdAt).toBe(original.createdAt);
    expect(renamed.name).toBe("Officina");
  });

  it("refuses an empty name and strips control characters", () => {
    const store = new MemoryStore();
    const original = loadIdentity(store);
    expect(saveIdentity(store, { name: "   " }).name).toBe(defaultDeviceName(original.id));
    expect(saveIdentity(store, { name: "A\u0000B<script>" }).name).toBe("ABscript");
    expect(saveIdentity(store, { name: "x".repeat(200) }).name.length).toBe(48);
  });

  it("works without a store at all", () => {
    const identity = loadIdentity(null);
    expect(identity.id.length).toBeGreaterThan(3);
  });
});
