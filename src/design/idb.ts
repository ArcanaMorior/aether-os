/**
 * The smallest IndexedDB wrapper that earns its place: a key/value store that
 * survives reloads and can hold structured-cloneable objects — which is exactly
 * what a File System Access handle is, and exactly what localStorage cannot do.
 */

import { logWarn } from "@/shared/log";

const DB_NAME = "aether";
const DB_VERSION = 1;
const STORE = "kv";

let opening: Promise<IDBDatabase> | null = null;

export function idbAvailable(): boolean {
  return "indexedDB" in globalThis && globalThis.indexedDB !== undefined;
}

function openDb(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
  });
  return opening;
}

export async function idbGet<T>(key: string): Promise<T | null> {
  if (!idbAvailable()) return null;
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB read failed"));
    });
  } catch (error) {
    logWarn("[aether] IndexedDB read failed", key, error);
    return null;
  }
}

export async function idbSet(key: string, value: unknown): Promise<boolean> {
  if (!idbAvailable()) return false;
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
  } catch (error) {
    logWarn("[aether] IndexedDB write failed", key, error);
    return false;
  }
}

export async function idbDelete(key: string): Promise<void> {
  if (!idbAvailable()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (error) {
    logWarn("[aether] IndexedDB delete failed", key, error);
  }
}
