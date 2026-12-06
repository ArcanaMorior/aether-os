/**
 * The multiverse: two timelines, compared.
 *
 * Branches already share their patches by pointer, so comparing them is a walk
 * over two materialised states — not a copy of two workspaces. What you get is
 * the honest question: *what would change if I took this branch's version?* —
 * and the ability to take it, path by path, into the branch you are on.
 *
 * Adoption is additive on purpose: it writes added and changed files, and never
 * deletes. A removal is a decision that deserves its own command, not a side
 * effect of comparing.
 */
import type { Kernel } from "./kernel";
import type { VfsSnapshot } from "./vfs";

export type DiffStatus = "added" | "removed" | "changed";

export interface BranchDiffEntry {
  path: string;
  status: DiffStatus;
  /** Bytes in the source (adopting) branch. */
  sourceBytes: number;
  /** Bytes in the target (current) branch; 0 when absent. */
  targetBytes: number;
}

export interface BranchComparison {
  source: { id: string; name: string };
  target: { id: string; name: string };
  entries: BranchDiffEntry[];
  added: number;
  removed: number;
  changed: number;
}

/** Resolves every file path in a snapshot, parents first. */
export function snapshotFiles(snapshot: VfsSnapshot): Map<string, string> {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const paths = new Map<string, string>();
  const walk = (id: string, path: string): void => {
    const node = byId.get(id);
    if (!node) return;
    if (node.kind === "file") {
      paths.set(path, node.content);
      return;
    }
    for (const childId of node.children) {
      const child = byId.get(childId);
      if (!child) continue;
      walk(childId, path === "/" ? `/${child.name}` : `${path}/${child.name}`);
    }
  };
  walk(snapshot.rootId, "/");
  return paths;
}

export function diffSnapshots(source: VfsSnapshot, target: VfsSnapshot): BranchDiffEntry[] {
  const from = snapshotFiles(source);
  const to = snapshotFiles(target);
  const entries: BranchDiffEntry[] = [];

  for (const [path, content] of from) {
    const other = to.get(path);
    if (other === undefined) entries.push({ path, status: "added", sourceBytes: content.length, targetBytes: 0 });
    else if (other !== content) {
      entries.push({ path, status: "changed", sourceBytes: content.length, targetBytes: other.length });
    }
  }
  for (const [path, content] of to) {
    if (!from.has(path)) entries.push({ path, status: "removed", sourceBytes: 0, targetBytes: content.length });
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

/** Compares `sourceId` against the active branch (or another target). */
export function compareBranches(kernel: Kernel, sourceId: string, targetId?: string): BranchComparison | null {
  const branches = kernel.history.branchesSummary();
  const source = branches.find((branch) => branch.id === sourceId);
  const target = targetId ? branches.find((branch) => branch.id === targetId) : branches.find((branch) => branch.active);
  if (!source || !target) return null;

  const sourceSnapshot = kernel.history.branchSnapshot(source.id);
  const targetSnapshot = kernel.history.branchSnapshot(target.id);
  if (!sourceSnapshot || !targetSnapshot) return null;

  const entries = diffSnapshots(sourceSnapshot, targetSnapshot);
  return {
    source: { id: source.id, name: source.name },
    target: { id: target.id, name: target.name },
    entries,
    added: entries.filter((entry) => entry.status === "added").length,
    removed: entries.filter((entry) => entry.status === "removed").length,
    changed: entries.filter((entry) => entry.status === "changed").length,
  };
}

export interface AdoptResult {
  ok: boolean;
  error?: string;
  written: number;
  skipped: number;
}

/**
 * Takes files from `sourceId` into the active branch. Paths the source does not
 * have are skipped rather than deleted.
 */
export function adoptFromBranch(kernel: Kernel, sourceId: string, paths: string[]): AdoptResult {
  const snapshot = kernel.history.branchSnapshot(sourceId);
  if (!snapshot) return { ok: false, error: "Unknown branch.", written: 0, skipped: 0 };
  const files = snapshotFiles(snapshot);

  let written = 0;
  let skipped = 0;
  for (const path of paths) {
    const content = files.get(path);
    if (content === undefined) {
      skipped += 1;
      continue;
    }
    kernel.withCause({ source: "system", app: "multiverse" }, () => {
      kernel.fs.write(path, content, { createParents: true });
    });
    written += 1;
  }
  kernel.history.flush();
  return { ok: true, written, skipped };
}
