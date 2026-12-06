/**
 * Content-addressed blobs.
 *
 * The filesystem is text; images, PDFs and archives are not. The old answer was a
 * side channel — a mount inventory that only existed while the folder was
 * mounted. A blob store closes the seam: bytes live in the workspace, named by
 * their SHA-256, so they are deduplicated, verifiable, portable in a bundle and
 * referencable from anywhere (`aether://blob/<hash>`).
 *
 * Base64 in a text file is deliberately boring: it costs a third more bytes and
 * keeps every existing guarantee (export, bundle, timeline, encryption) without a
 * second storage engine.
 */
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";

export const BLOBS_DIR = "/system/blobs";
export const BLOB_REF = "aether://blob/";
const MAX_BLOB_BYTES = 8_000_000;

export interface BlobInfo {
  hash: string;
  bytes: number;
  ref: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

/** Blobs keep their extension so the tree can preview them like any file. */
export function blobPath(hash: string, extension = "bin"): string {
  return `${BLOBS_DIR}/${hash}.${extension}`;
}

function extensionOf(name: string): string {
  const match = /\.[a-z0-9]{1,6}$/i.exec(name);
  return match ? match[0].slice(1).toLowerCase() : "bin";
}

/** Parses an `aether://blob/<hash>` reference; null when it is not one. */
export function hashOfRef(ref: string): string | null {
  if (!ref.startsWith(BLOB_REF)) return null;
  const hash = ref.slice(BLOB_REF.length).trim();
  return /^[0-9a-f]{64}$/.test(hash) ? hash : null;
}

export class BlobStore {
  private readonly urls = new Map<string, string>();

  constructor(private readonly fs: VirtualFileSystem) {}

  /** Stores bytes and returns their address. Identical bytes are stored once. */
  async put(bytes: Uint8Array<ArrayBuffer>, name = ""): Promise<BlobInfo | string> {
    if (bytes.length > MAX_BLOB_BYTES) return "That file is larger than the 8 MB blob limit.";
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const path = blobPath(hash, extensionOf(name));
    if (!this.fs.exists(path)) {
      try {
        this.fs.write(path, toBase64(bytes), { createParents: true });
      } catch (error) {
        logWarn("[aether] could not store a blob", error);
        return "Could not store that file in the workspace.";
      }
    }
    return { hash, bytes: bytes.length, ref: `${BLOB_REF}${hash}` };
  }

  /** The path a hash is stored at, whatever its extension turned out to be. */
  pathOf(hash: string): string | null {
    if (!this.fs.exists(BLOBS_DIR)) return null;
    const found = this.fs.list(BLOBS_DIR).find((node) => node.kind === "file" && node.name.startsWith(`${hash}.`));
    return found ? `${BLOBS_DIR}/${found.name}` : null;
  }

  has(hash: string): boolean {
    return this.pathOf(hash) !== null;
  }

  bytes(hash: string): Uint8Array<ArrayBuffer> | null {
    const path = this.pathOf(hash);
    if (!path) return null;
    try {
      return fromBase64(this.fs.read(path));
    } catch (error) {
      logWarn("[aether] could not read a blob", error);
      return null;
    }
  }

  /** An object URL for a stored blob, cached for the session. */
  url(hash: string): string | null {
    const cached = this.urls.get(hash);
    if (cached) return cached;
    const bytes = this.bytes(hash);
    if (!bytes) return null;
    const url = URL.createObjectURL(new Blob([bytes]));
    this.urls.set(hash, url);
    return url;
  }

  release(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  list(): BlobInfo[] {
    if (!this.fs.exists(BLOBS_DIR)) return [];
    return this.fs
      .list(BLOBS_DIR)
      .filter((node) => node.kind === "file")
      .map((node) => {
        const hash = node.name.split(".")[0] ?? node.name;
        const bytes = this.bytes(hash);
        return { hash, bytes: bytes?.length ?? 0, ref: `${BLOB_REF}${hash}` };
      });
  }
}
