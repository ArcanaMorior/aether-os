/**
 * Resume: the desktop remembers where you were.
 *
 * Deliberately per **window**, not per workspace: `AGENTS.md` says the desktop —
 * which modules are open, what has focus — stays per window, and two windows on
 * one origin share the workspace but not the desk. So this lives in
 * `localStorage`, next to the intent bar's own memory, and never travels in a
 * bundle. What you were reading is a property of *this* screen, not of the
 * workspace.
 *
 * The caret is part of the same promise, and it is kept by the editor itself
 * (`shared/caret.ts`), because only the editor knows where the textarea is.
 */
import type { Kernel } from "@/kernel/kernel";
import { browserStore, type KeyValueStore } from "@/shared/storage";

export const RESUME_KEY = "aether.desktop.v1";

/** A week. After that, "where I was" is a lie with a straight face. */
const MAX_AGE_MS = 7 * 24 * 3_600_000;

interface Desktop {
  appId: string;
  params: Record<string, string>;
  /** The module pinned beside the active one, if the stage was split. */
  split: string | null;
  at: number;
}

function read(store: KeyValueStore | null): Desktop | null {
  if (!store) return null;
  const raw = store.read(RESUME_KEY);
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const row = parsed as Record<string, unknown>;
  if (typeof row.appId !== "string" || !row.appId) return null;
  const params: Record<string, string> = {};
  if (typeof row.params === "object" && row.params !== null) {
    for (const [key, value] of Object.entries(row.params)) {
      if (typeof value === "string") params[key] = value;
    }
  }
  return {
    appId: row.appId,
    params,
    split: typeof row.split === "string" ? row.split : null,
    at: typeof row.at === "number" ? row.at : 0,
  };
}

function write(store: KeyValueStore | null, desktop: Desktop | null): void {
  if (!store) return;
  try {
    if (desktop) store.write(RESUME_KEY, JSON.stringify(desktop));
    else store.remove(RESUME_KEY);
  } catch {
    // A blocked storage costs a convenience, never a workspace.
  }
}

/** Persists the desk on every change that moves it. */
export function trackDesktop(
  kernel: Kernel,
  store: KeyValueStore | null = browserStore(),
): () => void {
  let split: string | null = read(store)?.split ?? null;

  const save = (): void => {
    const appId = kernel.activeAppId;
    if (!appId) return;
    const record = kernel.processes.get(appId);
    if (!record) return;
    write(store, {
      appId,
      params: { ...record.params },
      split: split && split !== appId ? split : null,
      at: Date.now(),
    });
  };

  const offs = [
    kernel.bus.on("process:spawn", save),
    kernel.bus.on("process:focus", save),
    kernel.bus.on("process:params", save),
    kernel.bus.on("process:close", () => {
      if (kernel.activeAppId) save();
      else write(store, null);
    }),
    kernel.bus.on("ui:split", ({ appId }) => {
      split = appId;
      save();
    }),
  ];

  // Attach happens after boot, so the first state of the desk has no event of
  // its own: without this, reading a file and reloading would forget it — the
  // commonest case there is.
  save();

  return () => {
    for (const off of offs) off();
  };
}

/**
 * Puts the desk back. Returns the module that was restored, or null when there
 * is nothing honest to restore: a stale record, an app that no longer exists, or
 * a module that refuses to open.
 */
export function restoreDesktop(
  kernel: Kernel,
  store: KeyValueStore | null = browserStore(),
): string | null {
  const desktop = read(store);
  if (!desktop) return null;
  if (Date.now() - desktop.at > MAX_AGE_MS) {
    write(store, null);
    return null;
  }
  const app = kernel.getApp(desktop.appId);
  if (!app) {
    write(store, null);
    return null;
  }
  const restored = kernel.launch(desktop.appId, desktop.params);
  if (!restored) return null;
  if (desktop.split && desktop.split !== desktop.appId && kernel.getApp(desktop.split)) {
    kernel.bus.emit("ui:split", { appId: desktop.split });
  }
  return desktop.appId;
}

export function forgetDesktop(store: KeyValueStore | null = browserStore()): void {
  write(store, null);
}
