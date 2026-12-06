import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { BLOB_REF, BLOBS_DIR, BlobStore, hashOfRef } from "../src/kernel/blobs";
import { VirtualFileSystem } from "../src/kernel/vfs";

function store(): { blobs: BlobStore; fs: VirtualFileSystem } {
  const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
  return { blobs: new BlobStore(fs), fs };
}

const PNG = new Uint8Array(new ArrayBuffer(11));
PNG.set([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

describe("blob store", () => {
  it("stores bytes under their hash and gives back the same bytes", async () => {
    const { blobs } = store();
    const info = await blobs.put(PNG);
    expect(typeof info).not.toBe("string");
    if (typeof info === "string") return;
    expect(info.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(info.ref).toBe(`${BLOB_REF}${info.hash}`);
    expect([...(blobs.bytes(info.hash) ?? [])]).toEqual([...PNG]);
  });

  it("deduplicates identical content", async () => {
    const { blobs, fs } = store();
    const first = await blobs.put(PNG);
    const second = await blobs.put(new Uint8Array(new Uint8Array(PNG)));
    if (typeof first === "string" || typeof second === "string") throw new Error("store failed");
    expect(second.hash).toBe(first.hash);
    // One file on disk, not two.
    expect(fs.list("/system/blobs")).toHaveLength(1);
  });

  it("refuses something too large to belong in a text workspace", async () => {
    const { blobs } = store();
    const huge = new Uint8Array(8_000_001);
    expect(await blobs.put(huge)).toContain("8 MB");
  });

  it("understands its own references and nothing else", () => {
    const hash = "a".repeat(64);
    expect(hashOfRef(`${BLOB_REF}${hash}`)).toBe(hash);
    expect(hashOfRef("https://example.com/x.png")).toBeNull();
    expect(hashOfRef(`${BLOB_REF}not-a-hash`)).toBeNull();
  });

  it("survives a restart: the bytes are in the workspace, not in memory", async () => {
    const { blobs, fs } = store();
    const info = await blobs.put(PNG);
    if (typeof info === "string") throw new Error(info);
    const reopened = new BlobStore(fs);
    expect(reopened.has(info.hash)).toBe(true);
    expect([...(reopened.bytes(info.hash) ?? [])]).toEqual([...PNG]);
    expect(blobs.pathOf(info.hash)).toBe(`${BLOBS_DIR}/${info.hash}.bin`);
  });

  it("keeps the extension, so a blob can be previewed like a file", async () => {
    const { blobs } = store();
    const info = await blobs.put(PNG, "photo.png");
    if (typeof info === "string") throw new Error(info);
    expect(blobs.pathOf(info.hash)).toBe(`${BLOBS_DIR}/${info.hash}.png`);
  });

  it("lists what it holds, with sizes", async () => {
    const { blobs } = store();
    await blobs.put(PNG, "photo.png");
    await blobs.put(new Uint8Array(new ArrayBuffer(4)).fill(7), "x.pdf");
    const list = blobs.list();
    expect(list).toHaveLength(2);
    expect([...list.map((item) => item.bytes)].sort((a, b) => a - b)).toEqual([4, PNG.length]);
  });
});
