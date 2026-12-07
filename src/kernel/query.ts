/**
 * Queries over the workspace.
 *
 * A file tree you can only browse is a filing cabinet. The moment you can *ask*
 * it — `tag:#oggi state:open since:7d`, in the intent bar, as a pipe source, as a
 * saved view — the workspace becomes something you interrogate instead of
 * navigate.
 *
 * The index is small and incremental: one document per file, tags and task
 * counts extracted once, updated on the change that touched the file, and built
 * in idle slices at boot so it never competes with the first paint.
 */
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";

export type QueryField = "tag" | "path" | "state" | "since" | "text" | "has";

export interface QueryTerm {
  field: QueryField;
  value: string;
}

export interface ParsedQuery {
  terms: QueryTerm[];
  /** Words with no field, matched against the file name and body. */
  free: string[];
  /** The original text, trimmed. */
  source: string;
}

const FIELDS: ReadonlySet<string> = new Set(["tag", "path", "state", "since", "text", "has"]);

/** Tolerant parser: anything unrecognised becomes free text, never an error. */
export function parseQuery(source: string): ParsedQuery {
  const terms: QueryTerm[] = [];
  const free: string[] = [];
  const tokens = source.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  for (const token of tokens) {
    const colon = token.indexOf(":");
    const field = colon > 0 ? token.slice(0, colon).toLowerCase() : "";
    if (colon > 0 && FIELDS.has(field) && colon < token.length - 1) {
      terms.push({ field: field as QueryField, value: token.slice(colon + 1).replace(/^"|"$/g, "") });
      continue;
    }
    const word = token.replace(/^"|"$/g, "").trim();
    if (word) free.push(word);
  }
  return { terms, free, source: source.trim() };
}

export interface IndexedDoc {
  path: string;
  name: string;
  text: string;
  tags: string[];
  openTasks: number;
  doneTasks: number;
  links: number;
  mtime: number;
}

export interface Hit {
  path: string;
  score: number;
  /** The line that matched, trimmed. */
  snippet: string;
  openTasks: number;
  doneTasks: number;
}

const MAX_INDEXED_BYTES = 400_000;
const TAG = /(?:^|\s)#([\p{L}\p{N}_-]{1,32})/gu;

/** Extracts what a query can ask about, once per file. */
export function indexDoc(path: string, text: string, mtime: number): IndexedDoc {
  const name = path.split("/").pop() ?? path;
  const tags = new Set<string>();
  for (const match of text.matchAll(TAG)) {
    const tag = match[1];
    if (tag) tags.add(tag.toLowerCase());
  }
  let openTasks = 0;
  let doneTasks = 0;
  for (const line of text.split("\n")) {
    if (/^\s*[-*+]\s+\[ \]/.test(line)) openTasks += 1;
    else if (/^\s*[-*+]\s+\[[xX]\]/.test(line)) doneTasks += 1;
  }
  const links = (text.match(/\]\([^)\s]+\)/g) ?? []).length;
  return {
    path,
    name,
    text: text.length > MAX_INDEXED_BYTES ? text.slice(0, MAX_INDEXED_BYTES) : text,
    tags: [...tags],
    openTasks,
    doneTasks,
    links,
    mtime,
  };
}

function sinceThreshold(value: string, now: number): number | null {
  const relative = /^(\d+)\s*([smhdw])$/i.exec(value.trim());
  if (relative) {
    const amount = Number.parseInt(relative[1] ?? "0", 10);
    const unit = (relative[2] ?? "d").toLowerCase();
    const scale = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[unit] ?? 86_400_000;
    return now - amount * scale;
  }
  const absolute = Date.parse(value);
  return Number.isNaN(absolute) ? null : absolute;
}

function snippetFor(doc: IndexedDoc, needle: string | null): string {
  if (!needle) {
    const first = doc.text.split("\n").find((line) => line.trim().length > 0) ?? "";
    return first.trim().slice(0, 120);
  }
  const lower = needle.toLowerCase();
  for (const line of doc.text.split("\n")) {
    if (line.toLowerCase().includes(lower)) return line.trim().slice(0, 160);
  }
  return doc.name;
}

/**
 * Scores one document against one query; null means "does not match".
 *
 * Ranking is not filtering: once a document matches, how *good* the match is
 * decides what a person sees first. The weights below are deliberately simple
 * and explainable — a name hit beats a body hit, a fresh file beats an old one,
 * a shallow path beats a deep one, and an unanswered task beats a finished one.
 */
export function scoreDoc(doc: IndexedDoc, query: ParsedQuery, now: number): Hit | null {
  let score = 0;
  let needle: string | null = null;

  for (const term of query.terms) {
    switch (term.field) {
      case "tag": {
        const wanted = term.value.toLowerCase().replace(/^#/, "");
        if (!doc.tags.includes(wanted)) return null;
        score += 40;
        break;
      }
      case "path": {
        const prefix = term.value.toLowerCase();
        if (!doc.path.toLowerCase().includes(prefix)) return null;
        score += 20;
        break;
      }
      case "state": {
        const wanted = term.value.toLowerCase();
        if (wanted === "open" && doc.openTasks === 0) return null;
        if (wanted === "done" && doc.doneTasks === 0) return null;
        if (wanted === "empty" && doc.text.trim().length > 0) return null;
        score += 15;
        break;
      }
      case "since": {
        const threshold = sinceThreshold(term.value, now);
        if (threshold === null || doc.mtime < threshold) return null;
        score += 10;
        break;
      }
      case "has": {
        const wanted = term.value.toLowerCase();
        if (wanted === "link" && doc.links === 0) return null;
        if (wanted === "task" && doc.openTasks + doc.doneTasks === 0) return null;
        score += 10;
        break;
      }
      case "text": {
        if (!doc.text.toLowerCase().includes(term.value.toLowerCase())) return null;
        needle = needle ?? term.value;
        score += 30;
        break;
      }
      default:
        return null;
    }
  }

  for (const word of query.free) {
    const lower = word.toLowerCase();
    const inName = doc.name.toLowerCase().includes(lower);
    const occurrences = countOccurrences(doc.text.toLowerCase(), lower);
    if (!inName && occurrences === 0) return null;
    // A name hit is worth much more than a body hit, and a repeated word counts
    // three times at most: enough to rank, not enough to dominate.
    if (inName) score += 25 + (doc.name.toLowerCase().startsWith(lower) ? 10 : 0);
    score += Math.min(3, occurrences) * 4;
    needle = needle ?? word;
  }

  // Tie-breakers that match how people look for things.
  const ageHours = Math.max(0, now - doc.mtime) / 3_600_000;
  score += Math.max(0, 12 - Math.round(ageHours / 12)); // fresh first, fading over ~6 days
  score += Math.min(6, doc.openTasks); // something still to do is worth finding
  const depth = doc.path.split("/").filter(Boolean).length;
  score -= Math.max(0, depth - 2) * 2; // shallower paths first

  return { path: doc.path, score, snippet: snippetFor(doc, needle), openTasks: doc.openTasks, doneTasks: doc.doneTasks };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let at = haystack.indexOf(needle);
  while (at !== -1 && count < 8) {
    count += 1;
    at = haystack.indexOf(needle, at + needle.length);
  }
  return count;
}

export interface IndexStats {
  documents: number;
  pending: number;
  builtAt: number | null;
}

/**
 * The index. It never blocks: `schedule()` indexes a slice of files per idle
 * callback, and a change re-indexes exactly one path.
 */
export class WorkspaceIndex {
  private readonly docs = new Map<string, IndexedDoc>();
  private queue: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private builtAt: number | null = null;

  constructor(
    private readonly fs: VirtualFileSystem,
    private readonly now: () => number = Date.now,
  ) {}

  stats(): IndexStats {
    return { documents: this.docs.size, pending: this.queue.length, builtAt: this.builtAt };
  }

  /** Queues a full rebuild in idle slices. Safe to call more than once. */
  schedule(): void {
    this.queue = this.listPaths();
    this.pump();
  }

  /** Re-indexes one path (or drops it when it no longer exists). */
  touch(path: string): void {
    if (!this.fs.exists(path)) {
      this.docs.delete(path);
      return;
    }
    const node = this.fs.stat(path);
    if (!node || node.kind !== "file") return;
    try {
      this.docs.set(path, indexDoc(path, this.fs.read(path), node.updatedAt));
    } catch (error) {
      logWarn("[aether] could not index a file", path, error);
    }
  }

  /** Blocking rebuild — the honest choice in tests, never in the shell. */
  rebuild(): void {
    this.docs.clear();
    for (const path of this.listPaths()) this.touch(path);
    this.queue = [];
    this.builtAt = this.now();
  }

  search(source: string, limit = 12): Hit[] {
    const query = parseQuery(source);
    if (query.terms.length === 0 && query.free.length === 0) return [];
    const at = this.now();
    const hits: Hit[] = [];
    for (const doc of this.docs.values()) {
      const hit = scoreDoc(doc, query, at);
      if (hit) hits.push(hit);
    }
    return hits
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .slice(0, limit);
  }

  /**
   * Which documents point at this path. The reverse edge of the link graph, and
   * the reason a delete can say what it is about to break *before* it breaks it.
   *
   * Markdown links are written as absolute paths, as relative paths and as bare
   * names, so the comparison is on the resolved target and on the basename —
   * generous on purpose, like every warning that exists to prevent a loss.
   */
  referencesTo(path: string, limit = 5): string[] {
    const name = path.split("/").pop() ?? path;
    const out: string[] = [];
    for (const doc of this.docs.values()) {
      if (doc.path === path) continue;
      if (!doc.text.includes("](")) continue;
      let hit = false;
      for (const match of doc.text.matchAll(/\]\(\s*([^)\s]+)/g)) {
        const target = match[1] ?? "";
        if (target === path || target === name || target.endsWith(`/${name}`)) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      out.push(doc.path);
      if (out.length >= limit) break;
    }
    return out;
  }

  private listPaths(): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
      let entries: Array<{ name: string; kind: string }>;
      try {
        entries = this.fs.list(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        const path = dir === "/" ? `/${entry.name}` : `${dir}/${entry.name}`;
        if (entry.kind === "dir") walk(path);
        else out.push(path);
      }
    };
    walk("/");
    return out;
  }

  private pump(): void {
    if (this.timer !== null || this.queue.length === 0) return;
    const run = (): void => {
      this.timer = null;
      const end = this.now() + 8; // an 8 ms slice, then yield
      while (this.queue.length > 0 && this.now() < end) {
        const path = this.queue.shift();
        if (path) this.touch(path);
      }
      if (this.queue.length === 0) this.builtAt = this.now();
      else this.pump();
    };
    this.timer = setTimeout(run, 16);
  }
}
