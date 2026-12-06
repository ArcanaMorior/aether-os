import type { FsChange, Settings } from "@/shared/types";
import { uid } from "@/shared/util";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";
import type { VirtualFileSystem } from "./vfs";

/**
 * Sessions: one workspace, many windows.
 *
 * Every browser tab is its own kernel, which would normally mean two private
 * desktops. This module links them over `BroadcastChannel` and mirrors the
 * workspace — the filesystem and the settings — so a note typed in one window
 * appears in the other without a server, an account or a socket.
 *
 * What is shared is the machine. What is not shared is the desktop: each
 * session keeps its own open modules and its own focus, because two cursors
 * fighting over one stage is a bug, not a feature.
 */

const DEFAULT_CHANNEL = "aether:sessions";
const DEFAULT_HEARTBEAT_MS = 4_000;
const DEFAULT_PEER_TTL_MS = 12_000;

type LinkOp =
  | { op: "write"; path: string; content: string }
  | { op: "mkdir"; path: string }
  | { op: "remove"; path: string; recursive: boolean }
  | { op: "move"; from: string; to: string };

type LinkMessage =
  | { t: "hello" | "ping" | "bye"; id: string }
  | { t: "ops"; id: string; seq: number; ops: LinkOp[] }
  | { t: "settings"; id: string; seq: number; settings: Settings };

/** The filesystem surface the link replays into. */
export type LinkFs = Pick<
  VirtualFileSystem,
  "read" | "write" | "mkdir" | "remove" | "move" | "exists"
>;

export interface LinkOptions {
  channel?: string;
  enabled?: boolean;
  heartbeatMs?: number;
  peerTtlMs?: number;
}

export interface LinkDeps {
  bus: EventBus<KernelEventMap>;
  fs: LinkFs;
  setSettings: (patch: Partial<Settings>) => void;
  now?: () => number;
}

export class SessionLink {
  /** False when the platform has no BroadcastChannel: the shell says so plainly. */
  readonly available: boolean;
  private readonly id = uid("session");
  private readonly channelName: string;
  private readonly heartbeatMs: number;
  private readonly peerTtlMs: number;
  private readonly now: () => number;
  private readonly peerMap = new Map<string, number>();
  private readonly offs: Array<() => void> = [];
  private readonly remoteSeq = new Map<string, number>();
  private channel: BroadcastChannel | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private applying = false;
  private started = false;
  private mirrored = 0;

  constructor(private readonly deps: LinkDeps, options: LinkOptions = {}) {
    this.available = options.enabled !== false && typeof BroadcastChannel === "function";
    this.channelName = options.channel ?? DEFAULT_CHANNEL;
    this.heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    this.peerTtlMs = options.peerTtlMs ?? DEFAULT_PEER_TTL_MS;
    this.now = deps.now ?? Date.now;
  }

  get peers(): number {
    return this.peerMap.size;
  }

  /** Ops this session received from a peer — the counter the UI reports. */
  get mirroredOps(): number {
    return this.mirrored;
  }

  get sessionId(): string {
    return this.id;
  }

  /** Called once the kernel has hydrated, so boot traffic is never mirrored. */
  start(): void {
    if (!this.available || this.started) return;
    this.started = true;
    try {
      this.channel = new BroadcastChannel(this.channelName);
    } catch (error) {
      console.warn("[aether] linked sessions unavailable", error);
      return;
    }
    this.channel.addEventListener("message", (event) => this.receive(event.data));
    this.offs.push(
      this.deps.bus.on("fs:change", (change) => this.onFsChange(change)),
      this.deps.bus.on("settings:change", (settings) => {
        if (this.applying) return;
        this.post({ t: "settings", id: this.id, seq: ++this.seq, settings: { ...settings } });
      }),
    );
    this.post({ t: "hello", id: this.id });
    this.timer = setInterval(() => this.heartbeat(), this.heartbeatMs);
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", () => this.stop());
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    for (const off of this.offs.splice(0)) off();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.post({ t: "bye", id: this.id });
    this.channel?.close();
    this.channel = null;
    this.peerMap.clear();
  }

  /* ——— Outbound ——————————————————————————————————————— */

  private onFsChange(change: FsChange): void {
    if (this.applying) return;
    const op = this.opFor(change);
    if (!op) return;
    this.post({ t: "ops", id: this.id, seq: ++this.seq, ops: [op] });
  }

  private opFor(change: FsChange): LinkOp | null {
    switch (change.type) {
      case "create":
      case "update":
        return change.node?.kind === "dir" ? { op: "mkdir", path: change.path } : this.writeOp(change.path);
      case "delete":
        return { op: "remove", path: change.path, recursive: true };
      case "move":
        return change.from ? { op: "move", from: change.from, to: change.path } : null;
      default:
        return null;
    }
  }

  private writeOp(path: string): LinkOp | null {
    try {
      return { op: "write", path, content: this.deps.fs.read(path) };
    } catch {
      // A binary or vanished node: nothing meaningful to mirror.
      return null;
    }
  }

  private post(message: LinkMessage): void {
    if (!this.channel) return;
    try {
      this.channel.postMessage(message);
    } catch (error) {
      console.warn("[aether] failed to mirror a change", error);
    }
  }

  /* ——— Inbound ——————————————————————————————————————— */

  private receive(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const message = raw as LinkMessage;
    if (typeof message.id !== "string" || message.id === this.id) return;
    if (message.t === "bye") {
      if (this.peerMap.delete(message.id)) this.emitPeers();
      return;
    }
    this.touch(message.id);
    if (message.t === "hello") {
      this.post({ t: "ping", id: this.id });
      return;
    }
    if (message.t === "ops") this.applyOps(message);
    if (message.t === "settings") this.applySettings(message);
  }

  private applyOps(message: Extract<LinkMessage, { t: "ops" }>): void {
    if (message.seq <= (this.remoteSeq.get(message.id) ?? 0)) return;
    this.remoteSeq.set(message.id, message.seq);
    this.applying = true;
    try {
      for (const op of message.ops) {
        try {
          this.applyOp(op);
          this.mirrored += 1;
        } catch (error) {
          console.warn("[aether] could not mirror a remote change", op, error);
        }
      }
    } finally {
      this.applying = false;
    }
  }

  private applyOp(op: LinkOp): void {
    switch (op.op) {
      case "write":
        this.deps.fs.write(op.path, op.content);
        return;
      case "mkdir":
        if (!this.deps.fs.exists(op.path)) this.deps.fs.mkdir(op.path, { recursive: true });
        return;
      case "remove":
        if (this.deps.fs.exists(op.path)) this.deps.fs.remove(op.path, { recursive: op.recursive });
        return;
      case "move":
        if (this.deps.fs.exists(op.from) && !this.deps.fs.exists(op.to)) {
          this.deps.fs.move(op.from, op.to);
        }
        return;
      default:
        return;
    }
  }

  private applySettings(message: Extract<LinkMessage, { t: "settings" }>): void {
    if (message.seq <= (this.remoteSeq.get(message.id) ?? 0)) return;
    this.remoteSeq.set(message.id, message.seq);
    this.applying = true;
    try {
      this.deps.setSettings(message.settings);
    } finally {
      this.applying = false;
    }
  }

  /* ——— Presence ——————————————————————————————————————— */

  private touch(id: string): void {
    const first = !this.peerMap.has(id);
    this.peerMap.set(id, this.now());
    if (first) this.emitPeers();
  }

  private heartbeat(): void {
    this.post({ t: "ping", id: this.id });
    const cutoff = this.now() - this.peerTtlMs;
    let changed = false;
    for (const [id, seen] of this.peerMap) {
      if (seen < cutoff) {
        this.peerMap.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitPeers();
  }

  private emitPeers(): void {
    this.deps.bus.emit("link:peers", { peers: this.peerMap.size, linked: this.started });
  }
}
