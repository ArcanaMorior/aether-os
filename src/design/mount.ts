/**
 * Mounting a real folder.
 *
 * The File System Access API hands back a directory handle that is
 * structured-cloneable, so it can be stored in IndexedDB and reused after a
 * reload — the permission is not transferable, but the handle is. That is the
 * difference between "import a copy" and "this folder is part of the
 * workspace".
 *
 * Everything here is a thin, defensive wrapper: the API is not in lib.dom for
 * this TS target, and every call can fail (permission revoked, folder moved,
 * user cancelled).
 */
import { idbDelete, idbGet, idbSet } from "@/design/idb";
import {
  MAX_MOUNT_BYTES,
  MAX_MOUNT_DEPTH,
  MAX_MOUNT_FILES,
  type DiskEntry,
  shouldSkipDirectory,
  shouldSkipFile,
} from "@/shared/mount";
import { logWarn } from "@/shared/log";

interface DirectoryHandle {
  readonly name: string;
  kind: "directory";
  values: () => AsyncIterableIterator<DirectoryHandle | FileHandle>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<DirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileHandle>;
  removeEntry?: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  queryPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

interface FileHandle {
  readonly name: string;
  kind: "file";
  getFile: () => Promise<File>;
  createWritable: () => Promise<{ write: (data: Blob | string) => Promise<void>; close: () => Promise<void> }>;
}

interface WindowWithDirectoryPicker {
  showDirectoryPicker?: (options?: { mode?: "read" | "readwrite"; id?: string }) => Promise<DirectoryHandle>;
}

export type MountMode = "read" | "write";

export interface MountRecord {
  mountPath: string;
  /**
   * `read` (the default) mirrors the folder in; nothing is ever written back.
   * `write` opts into write-through, per folder, as an explicit decision.
   */
  mode?: MountMode;
  /** Only the folder name is kept as data; the handle is the real payload. */
  name: string;
  handle: DirectoryHandle;
  mountedAt: number;
  fileCount: number;
}

const MOUNT_KEY = "aether.mount.v1";

// SAFETY: `showDirectoryPicker` is not in lib.dom for this TS target, so the
// window is widened to a shape with an optional method. Every use checks for a
// function before calling and treats anything else as "unsupported".
const picker = (): WindowWithDirectoryPicker => window as unknown as WindowWithDirectoryPicker;

export function canMountFolder(): boolean {
  return typeof picker().showDirectoryPicker === "function";
}

/** Opens the browser's folder picker. Null when the user cancels. */
export async function pickFolder(): Promise<DirectoryHandle | null> {
  const show = picker().showDirectoryPicker;
  if (!show) return null;
  try {
    return await show({ mode: "readwrite", id: "aether-mount" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    logWarn("[aether] folder picker failed", error);
    return null;
  }
}

/**
 * Checks the permission the workspace needs, asking only when `ask` is true.
 * Browsers never re-grant silently after a reload, so boot must not prompt.
 */
export async function ensurePermission(
  handle: DirectoryHandle,
  options: { ask: boolean } = { ask: false },
): Promise<boolean> {
  const mode = "readwrite" as const;
  try {
    const current = await handle.queryPermission?.({ mode });
    if (current === "granted") return true;
    if (!options.ask) return false;
    const asked = await handle.requestPermission?.({ mode });
    return asked === "granted";
  } catch (error) {
    logWarn("[aether] folder permission check failed", error);
    return false;
  }
}

function directoryOf(relative: string): string[] {
  const parts = relative.split("/");
  parts.pop();
  return parts.filter((part) => part.length > 0);
}

/** Walks the folder, returning the text files a mirror can hold. */
export async function readFolderTree(handle: DirectoryHandle): Promise<{
  entries: DiskEntry[];
  skipped: number;
  truncated: boolean;
}> {
  const entries: DiskEntry[] = [];
  let skipped = 0;
  let truncated = false;

  const walk = async (dir: DirectoryHandle, prefix: string, depth: number): Promise<void> => {
    if (depth > MAX_MOUNT_DEPTH) {
      truncated = true;
      return;
    }
    for await (const child of dir.values()) {
      if (entries.length >= MAX_MOUNT_FILES) {
        truncated = true;
        return;
      }
      const path = prefix ? `${prefix}/${child.name}` : child.name;
      if (child.kind === "directory") {
        if (shouldSkipDirectory(child.name)) {
          skipped += 1;
          continue;
        }
        await walk(child as DirectoryHandle, path, depth + 1);
        continue;
      }
      if (shouldSkipFile(child.name)) {
        skipped += 1;
        continue;
      }
      try {
        const file = await (child as FileHandle).getFile();
        if (file.size > MAX_MOUNT_BYTES) {
          skipped += 1;
          continue;
        }
        entries.push({ path, text: await file.text() });
      } catch (error) {
        logWarn("[aether] could not read a mounted file", path, error);
        skipped += 1;
      }
    }
  };

  await walk(handle, "", 0);
  return { entries, skipped, truncated };
}

/** Writes one file, creating the directories it needs. */
export async function writeDiskFile(
  handle: DirectoryHandle,
  relative: string,
  text: string,
): Promise<boolean> {
  try {
    let dir = handle;
    for (const part of directoryOf(relative)) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    const name = relative.split("/").pop() ?? "";
    if (!name) return false;
    const file = await dir.getFileHandle(name, { create: true });
    const writable = await file.createWritable();
    await writable.write(new Blob([text], { type: "text/plain;charset=utf-8" }));
    await writable.close();
    return true;
  } catch (error) {
    logWarn("[aether] could not write to the mounted folder", relative, error);
    return false;
  }
}

export async function removeDiskFile(handle: DirectoryHandle, relative: string): Promise<boolean> {
  try {
    let dir = handle;
    for (const part of directoryOf(relative)) {
      dir = await dir.getDirectoryHandle(part);
    }
    const name = relative.split("/").pop() ?? "";
    await dir.removeEntry?.(name);
    return true;
  } catch (error) {
    logWarn("[aether] could not remove a file from the mount", relative, error);
    return false;
  }
}

export interface InventoryEntry {
  /** Path relative to the mounted folder. */
  path: string;
  size: number;
}

/** Every file in the folder, text or not: the mirror holds text, the tree shows all. */
export async function listFolderInventory(handle: DirectoryHandle): Promise<{
  entries: InventoryEntry[];
  skipped: number;
}> {
  const entries: InventoryEntry[] = [];
  let skipped = 0;

  const walk = async (dir: DirectoryHandle, prefix: string, depth: number): Promise<void> => {
    if (depth > MAX_MOUNT_DEPTH || entries.length >= MAX_MOUNT_FILES * 2) {
      skipped += 1;
      return;
    }
    for await (const child of dir.values()) {
      const path = prefix ? `${prefix}/${child.name}` : child.name;
      if (child.kind === "directory") {
        if (shouldSkipDirectory(child.name)) {
          skipped += 1;
          continue;
        }
        await walk(child as DirectoryHandle, path, depth + 1);
        continue;
      }
      if (shouldSkipDirectory(child.name) || child.name.startsWith(".")) {
        skipped += 1;
        continue;
      }
      try {
        const file = await (child as FileHandle).getFile();
        if (file.size > 40_000_000) {
          skipped += 1;
          continue;
        }
        entries.push({ path, size: file.size });
      } catch (error) {
        logWarn("[aether] could not stat a mounted file", path, error);
        skipped += 1;
      }
    }
  };

  await walk(handle, "", 0);
  return { entries, skipped };
}

/** Reads one file as a blob, for previewing what the mirror cannot hold. */
export async function readFolderBlob(handle: DirectoryHandle, relative: string): Promise<Blob | null> {
  try {
    let dir = handle;
    const parts = relative.split("/");
    const name = parts.pop() ?? "";
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    const file = await dir.getFileHandle(name);
    // A File *is* a Blob; no conversion needed.
    return await file.getFile();
  } catch (error) {
    logWarn("[aether] could not read a mounted file", relative, error);
    return null;
  }
}

export async function saveMount(record: MountRecord): Promise<boolean> {
  return idbSet(MOUNT_KEY, record);
}

export async function loadMount(): Promise<MountRecord | null> {
  const record = await idbGet<MountRecord>(MOUNT_KEY);
  if (!record || typeof record.mountPath !== "string" || !record.handle) return null;
  return record;
}

export async function clearMount(): Promise<void> {
  await idbDelete(MOUNT_KEY);
}
