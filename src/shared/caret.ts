/**
 * Where the caret was.
 *
 * Part of the resume promise, kept by the editor because only the editor knows
 * where its textarea is. It is per window and per path, it is capped, and it is
 * stored next to the intent bar's memory rather than in the workspace: what you
 * were reading is a property of this screen, not of the files.
 */
import { browserStore, type KeyValueStore } from "./storage";

export const CARET_KEY = "aether.caret.v1";

/** Enough for the files someone actually revisits; not a database. */
const LIMIT = 40;

interface CaretEntry {
  path: string;
  offset: number;
  at: number;
}

function read(store: KeyValueStore | null): CaretEntry[] {
  if (!store) return [];
  const raw = store.read(CARET_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: CaretEntry[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.path !== "string") continue;
    if (typeof row.offset !== "number" || row.offset < 0) continue;
    out.push({
      path: row.path,
      offset: Math.round(row.offset),
      at: typeof row.at === "number" ? row.at : 0,
    });
  }
  return out;
}

export function rememberCaret(
  path: string,
  offset: number,
  now = Date.now(),
  store: KeyValueStore | null = browserStore(),
): void {
  if (!path || offset < 0) return;
  if (!store) return;
  const next = [
    { path, offset, at: now },
    ...read(store).filter((entry) => entry.path !== path),
  ].slice(0, LIMIT);
  try {
    store.write(CARET_KEY, JSON.stringify(next));
  } catch {
    // A full or blocked storage costs a convenience, not a workspace.
  }
}

/** The last offset in that file, or null when it was never open here. */
export function readCaret(
  path: string,
  store: KeyValueStore | null = browserStore(),
): number | null {
  const found = read(store).find((entry) => entry.path === path);
  return found ? found.offset : null;
}

export function forgetCaret(
  path: string,
  store: KeyValueStore | null = browserStore(),
): void {
  if (!store) return;
  const next = read(store).filter((entry) => entry.path !== path);
  try {
    store.write(CARET_KEY, JSON.stringify(next));
  } catch {
    // Nothing to recover.
  }
}
