/**
 * The habit line.
 *
 * The intent bar already remembers *what* you ran (recents). This remembers
 * *when*: the same intent, at the same hour, over and over. Alle 09:12 apri
 * sempre la stessa cosa — that is not a coincidence to be modelled, it is a
 * table of counts, and it is enough for the bar to say one line:
 *
 *     Continue · Open files
 *
 * Two rules keep it from becoming a nuisance. It needs to have happened at least
 * twice at this hour, and it stays quiet for ten minutes after you last did it
 * (predicting the thing someone just did is the fastest way to look stupid).
 */
import type { KeyValueStore } from "@/shared/storage";
import { browserStore } from "@/shared/storage";

export const HABITS_KEY = "aether.habits.v1";

/** Distinct (intent, hour) pairs kept. Older, rarer ones fall off the end. */
const LIMIT = 48;
const MIN_COUNT = 2;
const QUIET_MS = 10 * 60_000;

export interface Habit {
  /** Intent id, so the prediction can be resolved against the live registry. */
  id: string;
  /** The text that would be replayed in the bar. */
  input: string;
  title: string;
  /** Hour of day, 0–23. */
  hour: number;
  count: number;
  lastAt: number;
}

export interface HabitInput {
  id: string;
  input: string;
  title: string;
}

function read(store: KeyValueStore | null): Habit[] {
  if (!store) return [];
  const raw = store.read(HABITS_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: Habit[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.input !== "string") continue;
    if (typeof row.hour !== "number" || typeof row.count !== "number") continue;
    const hour = Math.min(23, Math.max(0, Math.round(row.hour)));
    out.push({
      id: row.id,
      input: row.input,
      title: typeof row.title === "string" ? row.title : row.input,
      hour,
      count: Math.max(1, Math.round(row.count)),
      lastAt: typeof row.lastAt === "number" ? row.lastAt : 0,
    });
  }
  return out;
}

export function rememberHabit(
  store: KeyValueStore | null,
  entry: HabitInput,
  now: number = Date.now(),
): void {
  if (!store) return;
  const input = entry.input.trim();
  if (!input) return;
  const hour = new Date(now).getHours();
  const habits = read(store);
  const found = habits.find((habit) => habit.id === entry.id && habit.hour === hour);
  if (found) {
    found.count += 1;
    found.lastAt = now;
    found.input = input;
    found.title = entry.title;
  } else {
    habits.push({ id: entry.id, input, title: entry.title, hour, count: 1, lastAt: now });
  }
  const trimmed = habits
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .slice(0, LIMIT);
  try {
    store.write(HABITS_KEY, JSON.stringify(trimmed));
  } catch {
    // A blocked or full storage must never break the palette.
  }
}

/**
 * What this hour usually means. Null when there is nothing confident to say —
 * which is the common case, and the reason the line can be trusted when it does
 * appear.
 */
export function predictNext(store: KeyValueStore | null, now: number = Date.now()): Habit | null {
  const habits = read(store);
  if (habits.length === 0) return null;
  const hour = new Date(now).getHours();
  const nearby = (candidate: number): number => {
    const distance = Math.min(
      Math.abs(candidate - hour),
      24 - Math.abs(candidate - hour),
    );
    return distance === 0 ? 2 : distance === 1 ? 1 : 0;
  };

  let best: Habit | null = null;
  let bestScore = 0;
  // A habit done twice in the same hour beats one done once in the hour either
  // side; the ring is why 23:00 and 00:00 are neighbours.
  for (const habit of habits) {
    const weight = nearby(habit.hour);
    if (weight === 0) continue;
    const score = habit.count * weight;
    if (score > bestScore || (score === bestScore && best && habit.lastAt > best.lastAt)) {
      best = habit;
      bestScore = score;
    }
  }

  if (!best || best.count < MIN_COUNT) return null;
  // A timestamp from the future (clock skew, a laptop that slept through a
  // timezone) must not silence the line for a year: only a recent past counts.
  const since = now - best.lastAt;
  if (since >= 0 && since < QUIET_MS) return null;
  return best;
}

export function forgetHabits(store: KeyValueStore | null): void {
  if (!store) return;
  try {
    store.remove(HABITS_KEY);
  } catch {
    // Nothing to recover.
  }
}

/**
 * The adapter the intent bar talks to.
 *
 * The bar owns rendering and knows nothing about hours or counts; this owns the
 * table. Keeping it on this side of the lazy boundary is what keeps the entry
 * clean: the bar holds two nullable callbacks, not a scoring function.
 */
export function forecastSource(): () => { id: string; input: string } | null {
  return () => {
    const habit = predictNext(browserStore());
    return habit ? { id: habit.id, input: habit.input } : null;
  };
}

export function observeIntent(entry: { id: string; input: string; title: string }): void {
  rememberHabit(browserStore(), entry);
}
