/**
 * Digest: every task in the workspace, in one list, tickable in place.
 *
 * The scanning and the toggle are pure functions over file content, so they are
 * testable without a DOM — and so the rewrite is one code path, whether it
 * happens in memory or (through a mount) on disk.
 */

export interface DigestLine {
  /** Absolute VFS path of the file the line belongs to. */
  path: string;
  /** 0-based line index inside that file. */
  index: number;
  /** The line as written, trimmed for display but preserved verbatim. */
  text: string;
  /** True when the line is a markdown task that is already ticked. */
  done: boolean;
  /** True when the line can be ticked (it carries a `[ ]` / `[x]` marker). */
  tickable: boolean;
}

export interface ScanOptions {
  /** Case-insensitive text to look for. Empty matches everything tickable. */
  pattern: string;
  /** Hard caps: a digest is a summary, not an export. */
  maxFiles?: number;
  maxLines?: number;
  maxFileBytes?: number;
  /** Directories to leave out, e.g. the seed's system folder. */
  skip?: string[];
}

export const DIGEST_DEFAULTS = {
  maxFiles: 500,
  maxLines: 400,
  maxFileBytes: 256_000,
} as const;

interface FsLike {
  list: (path?: string) => Array<{ name: string; kind: string }>;
  read: (path: string) => string;
  stat: (path: string) => { kind: string } | null;
}

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

/** The checkbox state of a line, or null when it has none. */
export function taskState(line: string): { done: boolean } | null {
  const match = TASK.exec(line);
  if (!match) return null;
  return { done: (match[2] ?? " ").toLowerCase() === "x" };
}

/** Flips `[ ]` → `[x]` and back. Returns null when the line has no marker. */
export function toggleTask(line: string): string | null {
  const match = TASK.exec(line);
  if (!match) return null;
  const done = (match[2] ?? " ").toLowerCase() === "x";
  const prefix = match[1] ?? "";
  const suffix = match[3] ?? "]";
  return `${prefix}${done ? " " : "x"}${suffix}${line.slice(match[0].length)}`;
}

/** Replaces one line of a document, preserving everything else byte for byte. */
export function replaceLine(content: string, index: number, next: string): string | null {
  const lines = content.split("\n");
  if (index < 0 || index >= lines.length) return null;
  lines[index] = next;
  return lines.join("\n");
}

/** Scans the workspace for lines matching the pattern. */
export function scanWorkspace(fs: FsLike, options: ScanOptions): DigestLine[] {
  const pattern = options.pattern.trim().toLowerCase();
  const maxFiles = options.maxFiles ?? DIGEST_DEFAULTS.maxFiles;
  const maxLines = options.maxLines ?? DIGEST_DEFAULTS.maxLines;
  const maxBytes = options.maxFileBytes ?? DIGEST_DEFAULTS.maxFileBytes;
  const skip = new Set(options.skip ?? []);

  const results: DigestLine[] = [];
  let visited = 0;

  const walk = (dir: string): void => {
    if (results.length >= maxLines || visited >= maxFiles) return;
    let entries: Array<{ name: string; kind: string }>;
    try {
      entries = fs.list(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxLines || visited >= maxFiles) return;
      const path = dir === "/" ? `/${entry.name}` : `${dir}/${entry.name}`;
      if (entry.kind === "dir") {
        if (skip.has(path)) continue;
        walk(path);
        continue;
      }
      visited += 1;
      let content: string;
      try {
        content = fs.read(path);
      } catch {
        continue;
      }
      if (content.length > maxBytes) continue;
      const lines = content.split("\n");
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? "";
        if (pattern && !line.toLowerCase().includes(pattern)) continue;
        const state = taskState(line);
        if (!pattern && !state) continue;
        results.push({
          path,
          index,
          text: line.trim(),
          done: state?.done ?? false,
          tickable: state !== null,
        });
        if (results.length >= maxLines) return;
      }
    }
  };

  walk("/");
  return results;
}

/** Groups a digest by file, keeping the order the scan produced. */
export function groupByFile(lines: DigestLine[]): Array<{ path: string; lines: DigestLine[] }> {
  const groups = new Map<string, DigestLine[]>();
  for (const line of lines) {
    const bucket = groups.get(line.path);
    if (bucket) bucket.push(line);
    else groups.set(line.path, [line]);
  }
  return [...groups.entries()].map(([path, items]) => ({ path, lines: items }));
}
