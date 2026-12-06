/**
 * Where the workspace lives.
 *
 * `localStorage` was the first home because it is synchronous and tiny — which
 * is also its limit: about 5 MB, string-only, and every tab writes the whole
 * thing. This store keeps the synchronous contract the kernel wants (a memory
 * image, written through on a debounce) but persists into IndexedDB, which has
 * a real quota and can hold more than a string.
 *
 * Three behaviours ride along:
 * - migration: an existing `localStorage` payload is read once and adopted;
 * - mirror: small payloads are still written to `localStorage`, so a session
 *   that predates this store keeps working (and so a full-quota error is still
 *   reported the way it was);
 * - encryption at rest, with the passphrase never stored anywhere.
 */
import type { EncryptedPayload } from "@/design/crypto";
import { idbAvailable, idbDelete, idbGet, idbSet } from "@/design/idb";
import type { KeyValueStore } from "@/shared/storage";
import { logWarn } from "@/shared/log";

/** Past this, the localStorage mirror is pointless: IndexedDB holds it. */
const MIRROR_LIMIT = 2_000_000;
const PERSIST_DELAY = 250;
const IDB_KEY = "workspace";

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

interface StoredRecord {
  v: 1;
  plain?: string;
  enc?: EncryptedPayload;
}

export interface StoreDescription {
  backend: "indexeddb" | "localstorage" | "memory";
  encrypted: boolean;
  bytes: number;
  mirrored: boolean;
}

export interface WorkspaceStore extends KeyValueStore {
  /** True when the payload is encrypted and this session has no key. */
  readonly locked: boolean;
  describe(): StoreDescription;
  flush(): Promise<void>;
  /** Encrypts everything from now on; the passphrase is kept in memory only. */
  enableEncryption(passphrase: string): Promise<boolean>;
  /** Rewrites the payload in plaintext. Returns false on a wrong passphrase. */
  disableEncryption(passphrase: string): Promise<boolean>;
}

export interface OpenOptions {
  key: string;
  /** Asked when the stored payload is encrypted; called again after a wrong try. */
  askPassphrase: (reason: "unlock", attempt: number) => Promise<string | null>;
  local?: StorageLike | null;
}

let current: WorkspaceStore | null = null;

export function currentStore(): WorkspaceStore | null {
  return current;
}

function localStore(): StorageLike | null {
  try {
    if (!("localStorage" in globalThis)) return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

class PersistentStore implements WorkspaceStore {
  private readonly values = new Map<string, string>();
  private readonly local: StorageLike | null;
  private persistTimer: ReturnType<typeof setTimeout> | undefined;
  private pending: Promise<void> = Promise.resolve();
  private passphrase: string | null = null;
  private storedEncrypted = false;
  private mirrored = false;
  private backend: StoreDescription["backend"] = "memory";

  constructor(
    private readonly key: string,
    local: StorageLike | null | undefined = undefined,
  ) {
    this.local = local === undefined ? localStore() : local;
  }

  get encrypted(): boolean {
    return this.storedEncrypted;
  }

  get locked(): boolean {
    return this.storedEncrypted && this.passphrase === null;
  }

  async open(options: OpenOptions): Promise<void> {
    if (!idbAvailable()) {
      this.backend = this.local ? "localstorage" : "memory";
      this.adopt(this.local?.getItem(options.key) ?? null);
      return;
    }
    this.backend = "indexeddb";
    const record = await idbGet<StoredRecord>(IDB_KEY);
    const mirrorRaw = this.local?.getItem(options.key) ?? null;
    if (!record) {
      // One-time adoption of the pre-IndexedDB payload.
      this.adopt(this.local?.getItem(options.key) ?? null);
      if (this.values.get(options.key) !== undefined) await this.persistNow();
      return;
    }
    if (record.enc) {
      this.storedEncrypted = true;
      // A wrong passphrase is the most common failure here, so it is retried
      // rather than silently dropping the user into an empty workspace.
      const { decryptText } = await import("@/design/crypto");
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const passphrase = await options.askPassphrase("unlock", attempt);
        if (!passphrase) return; // cancelled: locked, and saving stays off
        const plain = await decryptText(passphrase, record.enc);
        if (plain !== null) {
          this.passphrase = passphrase;
          this.hydrate(plain);
          return;
        }
        logWarn("[aether] passphrase did not decrypt the stored workspace");
      }
      return;
    }
    // The mirror is written synchronously on every save, so when it disagrees
    // with IndexedDB it is the fresher copy: a reload a few milliseconds after
    // a change would otherwise resurrect the older record.
    const chosen = mirrorRaw !== null && mirrorRaw !== record.plain ? mirrorRaw : record.plain ?? mirrorRaw;
    this.hydrate(chosen);
    if (chosen !== record.plain) await this.persistNow();
  }

  private adopt(raw: string | null): void {
    if (!raw) return;
    this.hydrate(raw);
  }

  private hydrate(raw: string | null): void {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { vfs?: unknown };
      if (!parsed || typeof parsed !== "object") return;
    } catch {
      return; // A corrupt payload is the kernel's problem to report, not ours.
    }
    this.values.set(this.key, raw);
  }

  read(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.values.set(key, value);
    // The mirror keeps the old contract: a full quota still surfaces as an
    // error, because the caller has always been told about it.
    if (!this.storedEncrypted) this.mirror(key, value);
    this.schedule();
  }

  remove(key: string): void {
    this.values.delete(key);
    this.local?.removeItem(key);
    this.schedule();
  }

  private mirror(key: string, value: string): void {
    if (!this.local) return;
    // Without IndexedDB this *is* the store: write it and let a quota error
    // reach the kernel, which is where the user is told.
    if (this.backend === "indexeddb" && value.length > MIRROR_LIMIT) {
      this.local.removeItem(key);
      this.mirrored = false;
      return;
    }
    this.local.setItem(key, value);
    this.mirrored = true;
  }

  private schedule(): void {
    if (this.persistTimer !== undefined) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      void this.persistNow();
    }, PERSIST_DELAY);
  }

  private async persistNow(): Promise<void> {
    if (this.backend !== "indexeddb") return;
    const plain = this.values.get(this.key);
    if (plain === undefined) {
      await idbDelete(IDB_KEY);
      return;
    }
    const record: StoredRecord = { v: 1 };
    if (this.storedEncrypted) {
      if (!this.passphrase) return;
      // Encryption is the rare path: its code loads when it is actually used.
      const { encryptText } = await import("@/design/crypto");
      record.enc = await encryptText(this.passphrase, plain);
    } else {
      record.plain = plain;
    }
    // Serialise writers: two tabs must not interleave halfway through a save.
    const run = async (): Promise<void> => {
      await idbSet(IDB_KEY, record);
    };
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    this.pending = this.pending.then(() =>
      locks?.request ? locks.request("aether:persist", run) : run(),
    );
    await this.pending;
  }

  async flush(): Promise<void> {
    if (this.persistTimer !== undefined) {
      clearTimeout(this.persistTimer);
      this.persistTimer = undefined;
    }
    await this.persistNow();
  }

  async enableEncryption(passphrase: string): Promise<boolean> {
    if (passphrase.trim().length < 8) return false;
    this.passphrase = passphrase;
    this.storedEncrypted = true;
    this.local?.removeItem(this.key);
    this.mirrored = false;
    await this.flush();
    return true;
  }

  async disableEncryption(passphrase: string): Promise<boolean> {
    const record = await idbGet<StoredRecord>(IDB_KEY);
    if (record?.enc) {
      const { decryptText } = await import("@/design/crypto");
      const plain = await decryptText(passphrase, record.enc);
      if (plain === null) return false;
    }
    this.passphrase = null;
    this.storedEncrypted = false;
    await this.flush();
    return true;
  }

  describe(): StoreDescription {
    const value = this.values.get(this.key) ?? "";
    return {
      backend: this.backend,
      encrypted: this.storedEncrypted,
      bytes: value.length,
      mirrored: this.mirrored,
    };
  }
}

export async function openWorkspaceStore(options: OpenOptions): Promise<WorkspaceStore> {
  const store = new PersistentStore(options.key, options.local);
  await store.open(options);
  current = store;
  return store;
}
