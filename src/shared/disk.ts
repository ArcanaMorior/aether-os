/**
 * Disk helpers that do not touch the DOM: what counts as text, what a safe
 * import name is, and how to avoid overwriting on a multi-file drop.
 */

/** 1 MB per file: past this, the editor's textarea is the wrong tool. */
export const MAX_DISK_BYTES = 1_000_000;

const TEXT_EXTENSIONS = [
  "md",
  "markdown",
  "txt",
  "text",
  "log",
  "json",
  "jsonc",
  "csv",
  "tsv",
  "yml",
  "yaml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "html",
  "htm",
  "css",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "xml",
  "sh",
  "py",
  "rs",
  "go",
  "c",
  "h",
  "cpp",
] as const;

/** The `accept` attribute the fallback picker offers. */
export const DISK_ACCEPT = TEXT_EXTENSIONS.map((ext) => `.${ext}`).join(",");

const TEXT_EXTENSION_SET: ReadonlySet<string> = new Set<string>(TEXT_EXTENSIONS);

export function isTextName(name: string): boolean {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  const extension = match?.[1]?.toLowerCase();
  return extension !== undefined && TEXT_EXTENSION_SET.has(extension);
}

/** A VFS-safe name for a file picked from disk; never empty, never a path. */
export function diskImportName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f<>:"|?*]/g, "")
    .replace(/^\.+/, "")
    .trim();
  if (!cleaned) return "imported.txt";
  return cleaned.slice(0, 96);
}

/**
 * `notes.md` + an existing `notes.md` becomes `notes 2.md`, then `notes 3.md`.
 * Directories on the target are counted too, so a folder never collides with a
 * file of the same name.
 */
export function uniqueName(desired: string, taken: Iterable<string>): string {
  const existing = new Set([...taken].map((name) => name.toLowerCase()));
  if (!existing.has(desired.toLowerCase())) return desired;
  const dot = desired.lastIndexOf(".");
  const stem = dot > 0 ? desired.slice(0, dot) : desired;
  const ext = dot > 0 ? desired.slice(dot) : "";
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${stem} ${n}${ext}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} ${Date.now()}${ext}`;
}
