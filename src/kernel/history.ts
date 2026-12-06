import type {
  HistorySummary,
  Settings,
} from "@/shared/types";
import { uid } from "@/shared/util";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";
import type { VirtualFileSystem, VfsNode, VfsSnapshot } from "./vfs";

type EntryKind = HistorySummary["kind"];

interface VfsPatch {
  add: VfsNode[];
  update: VfsNode[];
  remove: string[];
}

interface HistoryEntry extends HistorySummary {
  patch: VfsPatch | null;
  settings: Settings;
}

interface HistoryOptions {
  fs: VirtualFileSystem;
  bus: EventBus<KernelEventMap>;
  now?: () => number;
  getSettings: () => Settings;
  applySettings: (settings: Settings) => void;
  limit?: number;
}

const DEFAULT_LIMIT = 50;
const SNAPSHOT_DELAY = 420;

/**
 * Diff-based workspace timeline. Each entry stores only the nodes that changed
 * since the previous state, so 50 restore points cost roughly one VFS copy plus
 * the actual edits.
 */
export class History {
  private entries: HistoryEntry[] = [];
  private cursor = -1;
  private base: VfsSnapshot | null = null;
  private current: VfsSnapshot | null = null;
  private initialized = false;
  private suspended = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: { label: string; kind: EntryKind } | null = null;
  private readonly limit: number;

  constructor(private readonly options: HistoryOptions) {
    this.limit = options.limit ?? DEFAULT_LIMIT;
  }

  get canUndo(): boolean {
    return this.cursor > 0;
  }

  get canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.entries.length - 1;
  }

  get cursorIndex(): number {
    return this.cursor;
  }

  timeline(): { entries: HistorySummary[]; cursor: number } {
    return {
      entries: this.entries.map(({ patch: _patch, settings: _settings, ...summary }) => summary),
      cursor: this.cursor,
    };
  }

  /** Establish the initial state. Called once the workspace has booted. */
  reset(label: string): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.pending = null;
    const snapshot = this.options.fs.serialize();
    this.base = cloneSnapshot(snapshot);
    this.current = snapshot;
    this.entries = [
      {
        id: uid("hist"),
        at: this.options.now?.() ?? Date.now(),
        label,
        kind: "seed",
        patch: null,
        settings: { ...this.options.getSettings() },
      },
    ];
    this.cursor = 0;
    this.initialized = true;
    this.emit();
  }

  schedule(label: string, kind: EntryKind = "update", delay = SNAPSHOT_DELAY): void {
    if (!this.initialized || this.suspended) return;
    this.pending = { label, kind };
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const pending = this.pending;
      this.pending = null;
      if (pending) this.record(pending.label, pending.kind);
    }, delay);
  }

  flush(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const pending = this.pending;
    this.pending = null;
    if (pending) this.record(pending.label, pending.kind);
  }

  record(label: string, kind: EntryKind = "update"): void {
    if (!this.initialized || this.suspended || !this.current) return;
    const next = this.options.fs.serialize();
    const settings = { ...this.options.getSettings() };

    if (this.cursor < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.cursor + 1);
    }

    const patch = diffSnapshots(this.current, next);
    const last = this.entries[this.entries.length - 1];
    const settingsSame = last ? sameSettings(last.settings, settings) : false;
    if (isEmptyPatch(patch) && settingsSame) return;

    this.entries.push({
      id: uid("hist"),
      at: this.options.now?.() ?? Date.now(),
      label,
      kind,
      patch,
      settings,
    });
    this.cursor = this.entries.length - 1;
    this.current = next;

    while (this.entries.length > this.limit) {
      const promote = this.entries[1]?.patch;
      if (promote && this.base) this.base = applyPatch(this.base, promote);
      this.entries.shift();
      this.cursor = Math.max(0, this.cursor - 1);
    }
    this.emit();
  }

  restore(index: number): boolean {
    if (!this.initialized || index < 0 || index >= this.entries.length) return false;
    if (index === this.cursor) return false;
    const target = this.snapshotAt(index);
    const entry = this.entries[index];
    if (!target || !entry) return false;

    this.suspended = true;
    try {
      this.options.fs.hydrate(target);
      this.options.applySettings({ ...entry.settings });
    } catch (error) {
      this.suspended = false;
      throw error;
    }

    this.cursor = index;
    this.current = target;
    this.options.bus.emit("history:restore", { index, label: entry.label });
    this.options.bus.emit("fs:change", { type: "update", path: "/" });
    this.suspended = false;
    this.emit();
    return true;
  }

  private snapshotAt(index: number): VfsSnapshot | null {
    if (!this.base || index < 0 || index >= this.entries.length) return null;
    let snapshot = cloneSnapshot(this.base);
    for (let i = 1; i <= index; i += 1) {
      const patch = this.entries[i]?.patch;
      if (patch) snapshot = applyPatch(snapshot, patch);
    }
    return snapshot;
  }

  private emit(): void {
    this.options.bus.emit("history:change", {
      entries: this.entries.map(({ patch: _patch, settings: _settings, ...summary }) => summary),
      cursor: this.cursor,
    });
  }
}

function cloneNode(node: VfsNode): VfsNode {
  return node.kind === "dir" ? { ...node, children: [...node.children] } : { ...node };
}

function cloneSnapshot(snapshot: VfsSnapshot): VfsSnapshot {
  return {
    version: 1,
    rootId: snapshot.rootId,
    nodes: snapshot.nodes.map(cloneNode),
  };
}

function diffSnapshots(prev: VfsSnapshot, next: VfsSnapshot): VfsPatch {
  const before = new Map(prev.nodes.map((node) => [node.id, node]));
  const after = new Map(next.nodes.map((node) => [node.id, node]));
  const patch: VfsPatch = { add: [], update: [], remove: [] };

  for (const [id, node] of after) {
    const old = before.get(id);
    if (!old) {
      patch.add.push(cloneNode(node));
      continue;
    }
    if (serializeNode(old) !== serializeNode(node)) patch.update.push(cloneNode(node));
  }
  for (const id of before.keys()) {
    if (!after.has(id)) patch.remove.push(id);
  }
  return patch;
}

function serializeNode(node: VfsNode): string {
  return JSON.stringify(node);
}

function applyPatch(snapshot: VfsSnapshot, patch: VfsPatch): VfsSnapshot {
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, cloneNode(node)]));
  for (const id of patch.remove) nodes.delete(id);
  for (const node of patch.update) nodes.set(node.id, cloneNode(node));
  for (const node of patch.add) nodes.set(node.id, cloneNode(node));
  return {
    version: 1,
    rootId: snapshot.rootId,
    nodes: [...nodes.values()],
  };
}

function isEmptyPatch(patch: VfsPatch): boolean {
  return patch.add.length === 0 && patch.update.length === 0 && patch.remove.length === 0;
}

function sameSettings(a: Settings, b: Settings): boolean {
  return (
    a.theme === b.theme &&
    a.accent === b.accent &&
    a.density === b.density &&
    a.reduceMotion === b.reduceMotion &&
    a.mode === b.mode
  );
}
