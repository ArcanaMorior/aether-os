/** Pure helpers only: no DOM, no kernel imports. */

import { localeDateLocale, t } from "./i18n";

let idCounter = 0;

/** Short, collision-resistant id. Not a UUID, on purpose: ids stay readable. */
export function uid(prefix = "n"): string {
  idCounter = (idCounter + 1) % 0xffff;
  const time = Date.now().toString(36).slice(-5);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${time}${idCounter.toString(36)}${rand}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function formatClock(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date
    .getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

export function formatDay(date: Date): string {
  return date
    .toLocaleDateString(localeDateLocale(), { day: "2-digit", month: "short" })
    .toUpperCase();
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(localeDateLocale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatRelative(ts: number, now = Date.now()): string {
  const delta = Math.max(0, now - ts);
  if (delta < 45_000) return t("just now");
  if (delta < 3_600_000) return t("{n}m ago", { n: Math.round(delta / 60_000) });
  if (delta < 86_400_000) return t("{n}h ago", { n: Math.round(delta / 3_600_000) });
  if (delta < 7 * 86_400_000) return t("{n}d ago", { n: Math.round(delta / 86_400_000) });
  return formatDate(ts);
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number,
): ((...args: Args) => void) & { cancel: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: Args | undefined;

  const invoke = (): void => {
    timer = undefined;
    if (lastArgs) {
      const args = lastArgs;
      lastArgs = undefined;
      fn(...args);
    }
  };

  const wrapped = (...args: Args): void => {
    lastArgs = args;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(invoke, waitMs);
  };

  wrapped.cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    lastArgs = undefined;
  };

  wrapped.flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    invoke();
  };

  return wrapped;
}

/** Human title from a file name. */
export function fileTitle(name: string): string {
  return name.replace(/\.(md|txt|json)$/i, "").replace(/[-_]+/g, " ");
}

export function sanitizeFileName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .trim();
  return cleaned.length > 0 ? cleaned : "Untitled";
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad/.test(navigator.platform);
}

/** Platform-aware label for the primary modifier. */
export function modLabel(): string {
  return isMacPlatform() ? "⌘" : "Ctrl";
}

export function normalizeCombo(combo: string): string {
  const parts = combo
    .toLowerCase()
    .replace(/\s+/g, "")
    .split("+")
    .filter(Boolean);
  const mods = new Set(parts.slice(0, -1));
  const key = parts[parts.length - 1] ?? "";
  const normalized = new Set<string>();
  if (mods.has("mod") || mods.has("meta") || mods.has("cmd") || mods.has("ctrl") || mods.has("control")) {
    normalized.add("mod");
  }
  if (mods.has("shift")) normalized.add("shift");
  if (mods.has("alt") || mods.has("option")) normalized.add("alt");
  const order = ["mod", "alt", "shift"].filter((m) => normalized.has(m));
  return [...order, key].join("+");
}
