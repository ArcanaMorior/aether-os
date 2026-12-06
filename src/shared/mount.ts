/**
 * Rules for mounting a real folder into the workspace.
 *
 * Pure on purpose: what to skip, how to name the mount and what a sync should
 * write or remove are decisions worth testing without a browser.
 */
import { isTextName } from "@/shared/disk";

export const MOUNT_ROOT = "/mnt";
export const MAX_MOUNT_FILES = 400;
export const MAX_MOUNT_DEPTH = 6;
export const MAX_MOUNT_BYTES = 1_000_000;

/** Directories that never earn a place in a workspace mirror. */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  ".idea",
  ".vscode",
]);

const SKIPPED_FILES: ReadonlySet<string> = new Set([".DS_Store", "Thumbs.db", ".gitignore", ".gitattributes"]);

export function shouldSkipDirectory(name: string): boolean {
  return SKIPPED_DIRECTORIES.has(name.toLowerCase());
}

export function shouldSkipFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (SKIPPED_FILES.has(name) || SKIPPED_FILES.has(lower)) return true;
  if (lower.startsWith(".")) return true; // dotfiles are usually secrets
  return !isTextName(name);
}

/** `/mnt` + a slug of the folder name, so two mounts never collide silently. */
export function mountPathFor(folderName: string, taken: Iterable<string> = []): string {
  const slug = folderName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "folder";
  const existing = new Set([...taken].map((path) => path.toLowerCase()));
  let candidate = `${MOUNT_ROOT}/${slug}`;
  for (let n = 2; existing.has(candidate.toLowerCase()); n += 1) {
    candidate = `${MOUNT_ROOT}/${slug}-${n}`;
  }
  return candidate;
}

export interface DiskEntry {
  /** Path relative to the mounted folder, e.g. `src/main.ts`. */
  path: string;
  text: string;
}

export interface SyncPlan {
  write: DiskEntry[];
  remove: string[];
  unchanged: number;
}

/**
 * Compares what is on disk with what the mirror already holds.
 * The mirror is the source of truth for paths it has; disk wins for content.
 */
export function planSync(
  mountPath: string,
  mirror: Map<string, string>,
  incoming: DiskEntry[],
): SyncPlan {
  const present = new Set<string>();
  const write: DiskEntry[] = [];
  let unchanged = 0;

  for (const entry of incoming) {
    const absolute = `${mountPath}/${entry.path}`;
    present.add(absolute);
    if (mirror.get(absolute) === entry.text) unchanged += 1;
    else write.push(entry);
  }

  const remove: string[] = [];
  for (const path of mirror.keys()) {
    if (!present.has(path)) remove.push(path);
  }
  return { write, remove, unchanged };
}

/** Absolute VFS path for a disk entry, normalising separators. */
export function mountFilePath(mountPath: string, relative: string): string {
  const clean = relative
    .split(/[/\\]+/)
    .filter((part) => part.length > 0 && part !== "." && part !== "..")
    .join("/");
  return `${mountPath}/${clean}`;
}

/** Relative path for a VFS path inside a mount; null when it is not inside. */
export function relativeToMount(mountPath: string, absolute: string): string | null {
  if (!absolute.startsWith(`${mountPath}/`)) return null;
  return absolute.slice(mountPath.length + 1);
}

/**
 * A mount writes to disk only when the operator opted in. Looking at a folder
 * must never rewrite the user's files: read-only until said otherwise.
 */
export function writeThroughAllowed(mode: "read" | "write" | undefined): boolean {
  return mode === "write";
}

/** The label a mount shows: what it will do to your disk. */
export function mountModeLabel(mode: "read" | "write" | undefined): "read-only" | "two-way" {
  return mode === "write" ? "two-way" : "read-only";
}
