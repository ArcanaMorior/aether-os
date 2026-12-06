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

/** One file change as it happened, with the path it happened to. */
export interface ReplayedChange {
  index: number;
  at: number;
  label: string;
  kind: string;
  path: string;
  /** File content after the change; empty for deletions. */
  text: string;
  nodeKind: "file" | "dir";
}

export interface BranchSummary {
  id: string;
  name: string;
  entries: number;
  cursor: number;
  active: boolean;
  createdAt: number;
}

interface Branch {
  id: string;
  name: string;
  base: VfsSnapshot | null;
  entries: HistoryEntry[];
  cursor: number;
  current: VfsSnapshot | null;
  createdAt: number;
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
  /**
   * Materialised states by entry index. Scrubbing back and forth must not
   * rebuild the same snapshot: one pass fills the cache, then a drag is a
   * pointer move.
   */
  private readonly cache = new Map<number, VfsSnapshot>();
  /**
   * Other timelines, kept alive while you work on this one. A fork copies the
   * patch list up to the cursor and shares the base snapshot, so branching costs
   * a pointer, not a workspace.
   */
  private readonly branches = new Map<string, Branch>();
  private activeBranch = "main";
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

  get branchName(): string {
    return this.branches.get(this.activeBranch)?.name ?? this.activeBranch;
  }

  /** A branch's state, without switching to it. */
  branchSnapshot(id: string): VfsSnapshot | null {
    if (id === this.activeBranch) return this.current;
    return this.branches.get(id)?.current ?? null;
  }

  branchesSummary(): BranchSummary[] {
    const rows: BranchSummary[] = [
      {
        id: this.activeBranch,
        name: this.branchName,
        entries: this.entries.length,
        cursor: this.cursor,
        active: true,
        createdAt: this.branches.get(this.activeBranch)?.createdAt ?? 0,
      },
    ];
    for (const [id, branch] of this.branches) {
      if (id === this.activeBranch) continue;
      rows.push({
        id,
        name: branch.name,
        entries: branch.entries.length,
        cursor: branch.cursor,
        active: false,
        createdAt: branch.createdAt,
      });
    }
    return rows;
  }

  /**
   * Starts a new timeline at `index`, leaving the current one intact and
   * switchable. This is the "continue from there, in parallel" move: both
   * branches keep their own states, the workspace is edited on one at a time.
   */
  fork(name?: string, index: number = this.cursor): string | null {
    if (!this.initialized || index < 0 || index >= this.entries.length) return null;
    this.saveActive();
    const at = this.snapshotAt(index);
    if (!at) return null;
    const id = uid("branch");
    const entries = this.entries.slice(0, index + 1).map((entry) => ({ ...entry }));
    const branch: Branch = {
      id,
      name: name?.trim() || `fork ${this.branches.size + 1}`,
      base: this.base,
      entries,
      cursor: entries.length - 1,
      current: at,
      createdAt: this.options.now?.() ?? Date.now(),
    };
    this.branches.set(id, branch);
    this.activeBranch = id;
    this.base = branch.base;
    this.entries = branch.entries;
    this.cursor = branch.cursor;
    this.current = branch.current;
    this.cache.clear();
    this.hydrateActive();
    this.emit();
    return id;
  }

  switchBranch(id: string): boolean {
    if (id === this.activeBranch) return false;
    const branch = this.branches.get(id);
    if (!branch) return false;
    this.flush();
    this.saveActive();
    this.activeBranch = id;
    this.base = branch.base;
    this.entries = branch.entries;
    this.cursor = branch.cursor;
    this.current = branch.current;
    this.cache.clear();
    this.hydrateActive();
    this.emit();
    return true;
  }

  /**
   * Makes the filesystem match the active branch. Switching a timeline is not a
   * bookkeeping detail: the workspace itself has to become that state, without
   * recording the switch as a new change.
   */
  private hydrateActive(): void {
    if (!this.current) return;
    const entry = this.entries[this.cursor];
    this.suspended = true;
    try {
      this.options.fs.hydrate(this.current);
      if (entry) this.options.applySettings({ ...entry.settings });
    } catch (error) {
      this.suspended = false;
      throw error;
    }
    this.suspended = false;
    this.options.bus.emit("fs:change", { type: "update", path: "/" });
  }

  private saveActive(): void {
    this.branches.set(this.activeBranch, {
      id: this.activeBranch,
      name: this.branchName,
      base: this.base,
      entries: this.entries,
      cursor: this.cursor,
      current: this.current,
      createdAt: this.branches.get(this.activeBranch)?.createdAt ?? (this.options.now?.() ?? Date.now()),
    });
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
    this.cache.clear();
    if (this.branches.size === 0) this.activeBranch = "main";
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
    this.cache.clear();

    for (const key of [...this.cache.keys()]) {
      if (key >= this.entries.length) this.cache.delete(key);
    }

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

  /** Materialised state at an entry. Cached: a drag re-reads, never rebuilds. */
  snapshotAt(index: number): VfsSnapshot | null {
    if (!this.base || index < 0 || index >= this.entries.length) return null;
    const cached = this.cache.get(index);
    if (cached) return cached;
    let snapshot = cloneSnapshot(this.base);
    for (let i = 1; i <= index; i += 1) {
      const patch = this.entries[i]?.patch;
      if (patch) snapshot = applyPatch(snapshot, patch);
    }
    this.cache.set(index, snapshot);
    return snapshot;
  }

  /**
   * Every file change in this timeline, oldest first, with the path resolved.
   *
   * This is what makes a rule auditable *before* you switch it on: the same
   * patches that restore a state can be replayed as a list of "what changed,
   * where, and to what".
   */
  changes(): ReplayedChange[] {
    const base = this.base;
    if (!base) return [];
    const byId = new Map(base.nodes.map((node) => [node.id, node]));
    const paths = new Map<string, string>();
    const childName = (id: string): string => byId.get(id)?.name ?? id;
    const walk = (id: string, path: string): void => {
      paths.set(id, path);
      const node = byId.get(id);
      if (node && node.kind === "dir") {
        for (const childId of node.children) walk(childId, `${path === "/" ? "" : path}/${childName(childId)}`);
      }
    };
    for (const node of base.nodes) {
      if (node.parentId === null || node.id === base.rootId) paths.set(node.id, "/");
    }
    const root = byId.get(base.rootId);
    if (root && root.kind === "dir") {
      for (const childId of root.children) walk(childId, `/${childName(childId)}`);
    }

    const out: ReplayedChange[] = [];
    for (let index = 1; index < this.entries.length; index += 1) {
      const entry = this.entries[index];
      if (!entry?.patch) continue;
      for (const node of entry.patch.add) {
        const parent = node.parentId ? paths.get(node.parentId) ?? "/" : "/";
        const path = parent === "/" ? `/${node.name}` : `${parent}/${node.name}`;
        paths.set(node.id, path);
        out.push({
          index,
          at: entry.at,
          label: entry.label,
          kind: "create",
          path,
          text: node.kind === "file" ? node.content : "",
          nodeKind: node.kind,
        });
      }
      for (const node of entry.patch.update) {
        const path = paths.get(node.id);
        if (!path) continue;
        out.push({
          index,
          at: entry.at,
          label: entry.label,
          kind: "update",
          path,
          text: node.kind === "file" ? node.content : "",
          nodeKind: node.kind,
        });
      }
      for (const id of entry.patch.remove) {
        const path = paths.get(id);
        paths.delete(id);
        if (!path) continue;
        out.push({ index, at: entry.at, label: entry.label, kind: "delete", path, text: "", nodeKind: "file" });
      }
    }
    return out;
  }

  /**
   * How different the entry at `index` is from the current state: what a
   * scrubber shows without materialising a whole workspace in the UI.
   */
  distanceTo(index: number): { added: number; removed: number; changed: number; total: number } {
    const target = this.snapshotAt(index);
    const current = this.current;
    if (!target || !current) return { added: 0, removed: 0, changed: 0, total: 0 };
    const before = new Map(current.nodes.map((node) => [node.id, node]));
    const after = new Map(target.nodes.map((node) => [node.id, node]));
    let added = 0;
    let removed = 0;
    let changed = 0;
    for (const [id, node] of after) {
      const old = before.get(id);
      if (!old) added += 1;
      else if (serializeNode(old) !== serializeNode(node)) changed += 1;
    }
    for (const id of before.keys()) if (!after.has(id)) removed += 1;
    return { added, removed, changed, total: added + removed + changed };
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
