import type { KeyValueStore } from "@/shared/storage";

export interface RecentIntent {
  id: string;
  /** The exact text that was in the intent bar, so it can be recalled. */
  input: string;
  title: string;
}

export const RECENTS_KEY = "aether.intent.recents.v1";
export const RECENTS_LIMIT = 6;

/**
 * The intent bar's own memory. It lives next to the palette, not in the kernel:
 * the kernel has no opinion about what the UI recently offered.
 */
export function loadRecents(store: KeyValueStore | null): RecentIntent[] {
  if (!store) return [];
  const raw = store.read(RECENTS_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: RecentIntent[] = [];
  for (const item of parsed) {
    if (!isRecord(item)) continue;
    if (typeof item.id !== "string" || typeof item.input !== "string") continue;
    const input = item.input.trim();
    const title = typeof item.title === "string" ? item.title : input;
    if (!input || !title) continue;
    if (out.some((entry) => entry.input.toLowerCase() === input.toLowerCase())) continue;
    out.push({ id: item.id, input, title });
    if (out.length >= RECENTS_LIMIT) break;
  }
  return out;
}

/** Newest first, deduplicated by the text the user would see again. */
export function rememberIntent(
  store: KeyValueStore | null,
  entry: RecentIntent,
): RecentIntent[] {
  const input = entry.input.trim();
  if (!input) return loadRecents(store);
  const next: RecentIntent[] = [
    { id: entry.id, input, title: entry.title },
    ...loadRecents(store).filter(
      (item) => item.input.toLowerCase() !== input.toLowerCase(),
    ),
  ].slice(0, RECENTS_LIMIT);
  if (store) {
    try {
      store.write(RECENTS_KEY, JSON.stringify(next));
    } catch {
      // A full or blocked storage must never break the palette.
    }
  }
  return next;
}

export function forgetRecents(store: KeyValueStore | null): void {
  if (!store) return;
  try {
    store.remove(RECENTS_KEY);
  } catch {
    // Ignore: nothing to recover here.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
