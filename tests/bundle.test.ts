import { describe, expect, it } from "vitest";
import { BUNDLE_FORMAT, bundleFileName, canonicalJson, createBundle, readBundle } from "../src/kernel/bundle";
import { loadDeviceKey } from "../src/kernel/device-key";
import { MemoryStore } from "../src/shared/storage";

const state = {
  version: 1,
  schema: 1,
  settings: { theme: "dark", accent: "signal" },
  vfs: {
    version: 1,
    rootId: "root",
    nodes: [
      { id: "root", kind: "dir" },
      { id: "a", kind: "file" },
    ],
  },
  session: { openApps: [], activeApp: null },
};

const identity = { id: "dev-1", name: "Workshop" };

describe("workspace bundles", () => {
  it("canonicalises JSON regardless of key order", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson([{ z: 1, a: 2 }])).toBe('[{"a":2,"z":1}]');
    expect(canonicalJson({ nested: { y: 1, x: 2 } })).toBe('{"nested":{"x":2,"y":1}}');
    expect(canonicalJson("text")).toBe('"text"');
    expect(canonicalJson(null)).toBe("null");
  });

  it("carries origin, counts and a digest", async () => {
    const raw = await createBundle({
      state,
      identity,
      appVersion: "0.1.0",
      label: "Release notes",
      recent: ["Created /notes/Plan.md"],
    });
    const read = await readBundle(raw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.bundle.manifest.format).toBe(BUNDLE_FORMAT);
    expect(read.bundle.manifest.origin.name).toBe("Workshop");
    expect(read.bundle.manifest.origin.id).toBe("dev-1");
    expect(read.bundle.manifest.counts).toEqual({ files: 1, dirs: 1 });
    expect(read.bundle.manifest.provenance.label).toBe("Release notes");
    expect(read.bundle.manifest.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a payload edited after signing", async () => {
    const raw = await createBundle({ state, identity, appVersion: "0.1.0" });
    const parsed = JSON.parse(raw) as { state: { vfs: { nodes: Array<{ kind: string }> } } };
    parsed.state.vfs.nodes[1] = { kind: "dir" };
    const tampered = JSON.stringify(parsed);
    expect(tampered).not.toBe(raw);
    const read = await readBundle(tampered);
    expect(read).toEqual({ ok: false, reason: "digest" });
  });

  it("refuses a different format and a broken file", async () => {
    expect(await readBundle("{")).toEqual({ ok: false, reason: "json" });
    expect(await readBundle(JSON.stringify({ manifest: { format: "nope" } }))).toEqual({
      ok: false,
      reason: "version",
    });
    const raw = await createBundle({ state, identity, appVersion: "0.1.0" });
    const noOrigin = JSON.parse(raw) as { manifest: Record<string, unknown> };
    delete noOrigin.manifest.origin;
    expect(await readBundle(JSON.stringify(noOrigin))).toEqual({ ok: false, reason: "shape" });
  });

  it("names the artifact after the device and the moment", () => {
    const name = bundleFileName({ id: "x", name: "Giulia's MacBook" }, Date.UTC(2026, 0, 2, 3, 4, 5));
    expect(name).toBe("giulia-s-macbook-2026-01-02-03-04-05.aether.json");
    expect(bundleFileName({ id: "x", name: "???" })).toMatch(/^aether-/);
  });

  it("signs the payload with the device key, and verifies it on open", async () => {
    const store = new MemoryStore();
    const key = await loadDeviceKey(store);
    const raw = await createBundle({
      state,
      identity,
      appVersion: "0.2.0",
      signer: async (payload) => ({
        key: key.publicJwk,
        sig: await key.sign(payload),
        fingerprint: key.fingerprint,
      }),
    });
    const parsed = JSON.parse(raw);
    expect(parsed.manifest.signature.alg).toBe("ES256");
    expect(parsed.manifest.signature.fingerprint).toBe(key.fingerprint);

    const read = await readBundle(raw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.signed).toBe(true);
    expect(read.fingerprint).toBe(key.fingerprint);
  });

  it("keeps the same key across loads, so a fingerprint means something", async () => {
    const store = new MemoryStore();
    const first = await loadDeviceKey(store);
    const second = await loadDeviceKey(store);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.publicJwk).toEqual(first.publicJwk);
  });

  it("reads an unsigned bundle, and says so instead of pretending", async () => {
    const raw = await createBundle({ state, identity, appVersion: "0.2.0" });
    const read = await readBundle(raw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.signed).toBe(false);
    expect(read.fingerprint).toBeUndefined();
  });

  it("refuses a bundle whose signature was replayed onto other contents", async () => {
    const store = new MemoryStore();
    const key = await loadDeviceKey(store);
    const raw = await createBundle({
      state,
      identity,
      appVersion: "0.2.0",
      signer: async (payload) => ({
        key: key.publicJwk,
        sig: await key.sign(payload),
        fingerprint: key.fingerprint,
      }),
    });
    const parsed = JSON.parse(raw);
    // Someone edits the workspace, then recomputes the digest to match — the
    // digest check passes, the signature is the thing that catches it.
    parsed.state.settings.theme = "light";
    const { digestOf } = await import("../src/kernel/bundle");
    parsed.manifest.digest = await digestOf(canonicalJson(parsed.state));

    const read = await readBundle(JSON.stringify(parsed));
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.reason).toBe("signature");
  });

  it("refuses a malformed signature instead of ignoring it", async () => {
    const store = new MemoryStore();
    const key = await loadDeviceKey(store);
    const raw = await createBundle({
      state,
      identity,
      appVersion: "0.2.0",
      signer: async () => ({ key: key.publicJwk, sig: "not-a-signature", fingerprint: key.fingerprint }),
    });
    const read = await readBundle(raw);
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.reason).toBe("signature");
  });
});
