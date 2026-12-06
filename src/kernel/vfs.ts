import { fuzzyBest } from "@/shared/fuzzy";
import type { FsChange, VfsNodeShallow } from "@/shared/types";
import { uid } from "@/shared/util";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";

export const ROOT_ID = "root";

export type MediaKind = "markdown" | "text" | "json";

interface VfsNodeBase {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface VfsDirNode extends VfsNodeBase {
  kind: "dir";
  children: string[];
}

export interface VfsFileNode extends VfsNodeBase {
  kind: "file";
  content: string;
}

export type VfsNode = VfsDirNode | VfsFileNode;

export interface VfsSnapshot {
  version: 1;
  rootId: string;
  nodes: VfsNode[];
}

export type VfsErrorCode =
  | "ENOENT"
  | "EEXIST"
  | "EISDIR"
  | "ENOTDIR"
  | "EINVAL"
  | "ENOTEMPTY"
  | "EROOT";

export class VfsError extends Error {
  constructor(
    readonly code: VfsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "VfsError";
  }
}

export function mediaOf(name: string): MediaKind {
  if (/\.json$/i.test(name)) return "json";
  if (/\.(md|markdown)$/i.test(name)) return "markdown";
  return "text";
}

export function normalizePath(input: string): string {
  const raw = input.trim();
  if (raw.includes("\0")) throw new VfsError("EINVAL", "Path contains a null byte");
  const segments: string[] = [];
  for (const part of raw.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return `/${segments.join("/")}`;
}

export function basename(path: string): string {
  const normalized = normalizePath(path);
  return normalized === "/" ? "/" : (normalized.split("/").pop() ?? "/");
}

export function dirname(path: string): string {
  const normalized = normalizePath(path);
  if (normalized === "/") return "/";
  const parts = normalized.split("/");
  parts.pop();
  return parts.length <= 1 ? "/" : parts.join("/");
}

interface VfsOptions {
  now?: () => number;
}

/**
 * In-memory tree filesystem. Every mutation emits a semantic event; paths are
 * derived, never stored, so moves stay O(1) on the node itself.
 */
export class VirtualFileSystem {
  private nodes = new Map<string, VfsNode>();
  private readonly bus: EventBus<KernelEventMap>;
  private readonly now: () => number;

  constructor(bus: EventBus<KernelEventMap>, options: VfsOptions = {}) {
    this.bus = bus;
    this.now = options.now ?? Date.now;
    const ts = this.now();
    this.nodes.set(ROOT_ID, {
      id: ROOT_ID,
      kind: "dir",
      name: "",
      parentId: null,
      children: [],
      createdAt: ts,
      updatedAt: ts,
    });
  }

  get root(): VfsDirNode {
    const root = this.nodes.get(ROOT_ID);
    if (!root || root.kind !== "dir") throw new VfsError("EROOT", "Root is missing");
    return root;
  }

  stat(path: string): VfsNode | null {
    const normalized = normalizePath(path);
    if (normalized === "/") return this.root;
    let current: VfsNode = this.root;
    for (const segment of normalized.slice(1).split("/")) {
      if (current.kind !== "dir") return null;
      const next = this.childByName(current, segment);
      if (!next) return null;
      current = next;
    }
    return current;
  }

  require(path: string): VfsNode {
    const node = this.stat(path);
    if (!node) throw new VfsError("ENOENT", `No such path: ${path}`);
    return node;
  }

  exists(path: string): boolean {
    return this.stat(path) !== null;
  }

  list(path = "/"): VfsNode[] {
    const node = this.require(path);
    if (node.kind !== "dir") throw new VfsError("ENOTDIR", `Not a directory: ${path}`);
    const children = node.children
      .map((id) => this.nodes.get(id))
      .filter((child): child is VfsNode => child !== undefined);
    return children.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    });
  }

  read(path: string): string {
    const node = this.require(path);
    if (node.kind !== "file") throw new VfsError("EISDIR", `Is a directory: ${path}`);
    return node.content;
  }

  write(
    path: string,
    content: string,
    options: { createParents?: boolean } = {},
  ): VfsFileNode {
    const normalized = normalizePath(path);
    if (normalized === "/") throw new VfsError("EISDIR", "Cannot write to root");

    const existing = this.stat(normalized);
    if (existing) {
      if (existing.kind === "dir") throw new VfsError("EISDIR", `Is a directory: ${path}`);
      if (existing.content !== content) {
        existing.content = content;
        existing.updatedAt = this.now();
        this.emit("update", normalized, existing);
      }
      return existing;
    }

    let parent = this.stat(dirname(normalized));
    if (!parent) {
      if (!options.createParents) {
        throw new VfsError("ENOENT", `Parent directory is missing: ${dirname(normalized)}`);
      }
      parent = this.mkdir(dirname(normalized), { recursive: true });
    }
    if (parent.kind !== "dir") throw new VfsError("ENOTDIR", "Parent is not a directory");

    const ts = this.now();
    const file: VfsFileNode = {
      id: uid("file"),
      kind: "file",
      name: basename(normalized),
      parentId: parent.id,
      content,
      createdAt: ts,
      updatedAt: ts,
    };
    this.nodes.set(file.id, file);
    parent.children.push(file.id);
    parent.updatedAt = ts;
    this.emit("create", normalized, file);
    return file;
  }

  touch(path: string): VfsFileNode {
    const existing = this.stat(path);
    if (existing) {
      if (existing.kind === "dir") throw new VfsError("EISDIR", `Is a directory: ${path}`);
      existing.updatedAt = this.now();
      this.emit("update", normalizePath(path), existing);
      return existing;
    }
    return this.write(path, "", { createParents: false });
  }

  mkdir(path: string, options: { recursive?: boolean } = {}): VfsDirNode {
    const normalized = normalizePath(path);
    if (normalized === "/") return this.root;

    const existing = this.stat(normalized);
    if (existing) {
      if (existing.kind === "file") throw new VfsError("EEXIST", `A file exists: ${path}`);
      return existing;
    }

    let parent = this.stat(dirname(normalized));
    if (!parent) {
      if (!options.recursive) {
        throw new VfsError("ENOENT", `Parent directory is missing: ${dirname(normalized)}`);
      }
      parent = this.mkdir(dirname(normalized), { recursive: true });
    }
    if (parent.kind !== "dir") throw new VfsError("ENOTDIR", "Parent is not a directory");

    const ts = this.now();
    const dir: VfsDirNode = {
      id: uid("dir"),
      kind: "dir",
      name: basename(normalized),
      parentId: parent.id,
      children: [],
      createdAt: ts,
      updatedAt: ts,
    };
    this.nodes.set(dir.id, dir);
    parent.children.push(dir.id);
    parent.updatedAt = ts;
    this.emit("create", normalized, dir);
    return dir;
  }

  remove(path: string, options: { recursive?: boolean } = {}): number {
    const normalized = normalizePath(path);
    if (normalized === "/") throw new VfsError("EROOT", "Cannot remove root");
    const node = this.require(normalized);
    if (node.kind === "dir" && node.children.length > 0 && !options.recursive) {
      throw new VfsError("ENOTEMPTY", `Directory is not empty: ${path}`);
    }

    const parent = node.parentId ? this.nodes.get(node.parentId) : null;
    if (parent && parent.kind === "dir") {
      parent.children = parent.children.filter((id) => id !== node.id);
      parent.updatedAt = this.now();
    }

    let removed = 0;
    const stack = [node];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) break;
      this.nodes.delete(current.id);
      removed += 1;
      if (current.kind === "dir") {
        for (const id of current.children) {
          const child = this.nodes.get(id);
          if (child) stack.push(child);
        }
      }
    }
    this.emit("delete", normalized, node);
    return removed;
  }

  move(from: string, to: string): VfsNode {
    const sourcePath = normalizePath(from);
    const targetPath = normalizePath(to);
    if (sourcePath === "/" || targetPath === "/") {
      throw new VfsError("EROOT", "Cannot move root");
    }
    if (sourcePath === targetPath) return this.require(sourcePath);
    const node = this.require(sourcePath);

    if (node.kind === "dir" && (targetPath === sourcePath || targetPath.startsWith(`${sourcePath}/`))) {
      throw new VfsError("EINVAL", "Cannot move a directory inside itself");
    }
    if (this.exists(targetPath)) {
      throw new VfsError("EEXIST", `Target already exists: ${to}`);
    }

    const newParent = this.stat(dirname(targetPath));
    if (!newParent) throw new VfsError("ENOENT", `Parent directory is missing: ${dirname(targetPath)}`);
    if (newParent.kind !== "dir") throw new VfsError("ENOTDIR", "Target parent is not a directory");

    const oldParent = node.parentId ? this.nodes.get(node.parentId) : null;
    if (oldParent && oldParent.kind === "dir") {
      oldParent.children = oldParent.children.filter((id) => id !== node.id);
      oldParent.updatedAt = this.now();
    }

    node.parentId = newParent.id;
    node.name = basename(targetPath);
    node.updatedAt = this.now();
    newParent.children.push(node.id);
    newParent.updatedAt = node.updatedAt;

    this.emit("move", targetPath, node, sourcePath);
    return node;
  }

  search(query: string, limit = 20): Array<{ path: string; node: VfsNode; score: number }> {
    const q = query.trim();
    if (!q) return [];
    const matches: Array<{ path: string; node: VfsNode; score: number }> = [];
    for (const node of this.nodes.values()) {
      if (node.id === ROOT_ID) continue;
      const path = this.pathOf(node.id);
      const match = fuzzyBest(q, path, [node.name]);
      if (match) matches.push({ path, node, score: match.score });
    }
    return matches
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  pathOf(nodeOrId: VfsNode | string): string {
    let node = typeof nodeOrId === "string" ? this.nodes.get(nodeOrId) : nodeOrId;
    if (!node) throw new VfsError("ENOENT", `Unknown node: ${String(nodeOrId)}`);
    const parts: string[] = [];
    const guard = new Set<string>();
    while (node && node.id !== ROOT_ID) {
      if (guard.has(node.id)) throw new VfsError("EINVAL", "Filesystem cycle detected");
      guard.add(node.id);
      parts.push(node.name);
      node = node.parentId ? this.nodes.get(node.parentId) : undefined;
    }
    let path = "";
    for (let i = parts.length - 1; i >= 0; i -= 1) path += `/${parts[i] ?? ""}`;
    return path || "/";
  }

  get nodeCount(): number {
    return this.nodes.size;
  }

  get byteSize(): number {
    let bytes = 0;
    for (const node of this.nodes.values()) {
      if (node.kind === "file") bytes += new TextEncoder().encode(node.content).length;
    }
    return bytes;
  }

  serialize(): VfsSnapshot {
    return {
      version: 1,
      rootId: ROOT_ID,
      nodes: [...this.nodes.values()].map(cloneNode),
    };
  }

  hydrate(snapshot: VfsSnapshot): void {
    if (
      !snapshot ||
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.nodes) ||
      snapshot.rootId !== ROOT_ID
    ) {
      throw new VfsError("EINVAL", "Unsupported filesystem snapshot");
    }

    const next = new Map<string, VfsNode>();
    for (const node of snapshot.nodes) {
      if (!node || typeof node.id !== "string" || next.has(node.id)) {
        throw new VfsError("EINVAL", "Duplicate or malformed node in snapshot");
      }
      if (node.kind !== "dir" && node.kind !== "file") {
        throw new VfsError("EINVAL", "Malformed node kind in snapshot");
      }
      if (node.kind === "dir" && !Array.isArray(node.children)) {
        throw new VfsError("EINVAL", "Malformed directory in snapshot");
      }
      next.set(node.id, cloneNode(node));
    }

    const root = next.get(ROOT_ID);
    if (!root || root.kind !== "dir" || root.parentId !== null) {
      throw new VfsError("EINVAL", "Snapshot root is invalid");
    }

    for (const node of next.values()) {
      if (node.id === ROOT_ID) continue;
      if (!node.parentId) throw new VfsError("EINVAL", `Missing parent for ${node.id}`);
      const parent = next.get(node.parentId);
      if (!parent || parent.kind !== "dir") {
        throw new VfsError("EINVAL", `Missing parent directory for ${node.id}`);
      }
      if (!parent.children.includes(node.id)) {
        throw new VfsError("EINVAL", `Unlinked node ${node.id}`);
      }
    }

    for (const node of next.values()) {
      if (node.kind !== "dir") continue;
      for (const childId of node.children) {
        const child = next.get(childId);
        if (!child || child.parentId !== node.id) {
          throw new VfsError("EINVAL", `Invalid child link in ${node.id}`);
        }
      }
    }

    this.nodes = next;
  }

  reset(): void {
    const ts = this.now();
    this.nodes = new Map([
      [
        ROOT_ID,
        {
          id: ROOT_ID,
          kind: "dir",
          name: "",
          parentId: null,
          children: [],
          createdAt: ts,
          updatedAt: ts,
        },
      ],
    ]);
  }

  private childByName(dir: VfsDirNode, name: string): VfsNode | null {
    for (const id of dir.children) {
      const child = this.nodes.get(id);
      if (child && child.name === name) return child;
    }
    return null;
  }

  private emit(type: FsChange["type"], path: string, node: VfsNode, from?: string): void {
    const change: FsChange = { type, path, node: shallow(node) };
    if (from) change.from = from;
    this.bus.emit("fs:change", change);
  }
}

function shallow(node: VfsNode): VfsNodeShallow {
  return {
    id: node.id,
    kind: node.kind,
    name: node.name,
    parentId: node.parentId,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  };
}

function cloneNode(node: VfsNode): VfsNode {
  return node.kind === "dir"
    ? { ...node, children: [...node.children] }
    : { ...node };
}
