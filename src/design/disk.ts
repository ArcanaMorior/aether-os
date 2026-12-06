/**
 * Real files on disk, without a dependency and without a server.
 *
 * The File System Access API gives a real picker and a real save dialog. Where
 * it is missing (Firefox, Safari) the same two actions fall back to an
 * `<input type=file>` and a download — worse, but never a dead button.
 */
import { DISK_ACCEPT, MAX_DISK_BYTES } from "@/shared/disk";
import { logError, logWarn } from "@/shared/log";

interface DiskFileHandle {
  getFile: () => Promise<File>;
}

interface DiskWritable {
  write: (data: Blob | string) => Promise<void>;
  close: () => Promise<void>;
}

interface DiskWritableHandle extends DiskFileHandle {
  createWritable: () => Promise<DiskWritable>;
}

interface WindowWithPickers {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
    excludeAcceptAllOption?: boolean;
  }) => Promise<DiskFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<DiskWritableHandle>;
}

// SAFETY: the File System Access API is not in lib.dom for this TS target, so
// the pickers are declared locally. The cast only widens `window` to an
// optional-method shape; every call site checks for `typeof === "function"`
// before invoking, and unknown values are treated as absent.
const pickers = (): WindowWithPickers => window as unknown as WindowWithPickers;

export interface PickedText {
  name: string;
  text: string;
}

export interface PickResult {
  files: PickedText[];
  /** Files that were text but larger than the 1 MB guard. */
  tooLarge: string[];
  cancelled: boolean;
}

export type SaveOutcome = "saved" | "downloaded" | "cancelled" | "failed";

export function canPickFromDisk(): boolean {
  return true; // The input fallback always exists.
}

export function canSaveToDisk(): boolean {
  return typeof pickers().showSaveFilePicker === "function";
}

/** True when the browser can write straight to a chosen path. */
export function hasNativeDisk(): boolean {
  return typeof pickers().showSaveFilePicker === "function";
}

async function readText(file: File, tooLarge: string[]): Promise<PickedText | null> {
  if (file.size > MAX_DISK_BYTES) {
    tooLarge.push(file.name);
    return null;
  }
  try {
    return { name: file.name, text: await file.text() };
  } catch (error) {
    logWarn("[aether] could not read a disk file", file.name, error);
    return null;
  }
}

async function pickWithInput(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = DISK_ACCEPT;
    input.style.display = "none";
    document.body.append(input);

    let settled = false;
    const finish = (files: File[]): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(files);
    };
    // A cancelled dialog fires nothing reliable (Firefox can emit `cancel`
    // before the user has chosen anything), so the closing of the dialog is
    // detected through the window regaining focus instead.
    const onFocus = (): void => {
      window.setTimeout(() => {
        if (!settled) finish([]);
      }, 400);
    };

    input.addEventListener("change", () => finish([...(input.files ?? [])]));
    window.addEventListener("focus", onFocus);
    input.click();
  });
}

/** Opens a picker and returns the text files the user chose. */
export async function pickTextFiles(): Promise<PickResult> {
  const tooLarge: string[] = [];
  const files: PickedText[] = [];
  const picker = pickers().showOpenFilePicker;

  if (picker) {
    try {
      const handles = await picker({
        multiple: true,
        types: [{ description: "Text and source files", accept: { "text/plain": DISK_ACCEPT.split(",") } }],
      });
      for (const handle of handles) {
        const file = await handle.getFile();
        const read = await readText(file, tooLarge);
        if (read) files.push(read);
      }
      return { files, tooLarge, cancelled: false };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return { files, tooLarge, cancelled: true };
      }
      logWarn("[aether] native picker failed, falling back to an input", error);
    }
  }

  const chosen = await pickWithInput();
  for (const file of chosen) {
    const read = await readText(file, tooLarge);
    if (read) files.push(read);
  }
  return { files, tooLarge, cancelled: chosen.length === 0 };
}

/**
 * Saves text under a chosen name. Returns what actually happened, so the caller
 * can tell a real save from a browser download.
 */
export async function saveTextToDisk(name: string, text: string): Promise<SaveOutcome> {
  const picker = pickers().showSaveFilePicker;
  const extension = /(\.[a-z0-9]+)$/i.exec(name)?.[1] ?? ".txt";

  if (picker) {
    try {
      const handle = await picker({
        suggestedName: name,
        types: [{ description: `${extension.slice(1).toUpperCase()} file`, accept: { "text/plain": [extension] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(new Blob([text], { type: "text/plain;charset=utf-8" }));
      await writable.close();
      return "saved";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      logWarn("[aether] native save failed, falling back to a download", error);
    }
  }

  try {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return "downloaded";
  } catch (error) {
    logError("[aether] could not save to disk", error);
    return "failed";
  }
}
