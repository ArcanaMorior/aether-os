import type { FsChange, Settings, ToastTone } from "@/shared/types";
import { uid } from "@/shared/util";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";
import { merge3, orderSides } from "./merge";
import type { VirtualFileSystem } from "./vfs";
import { t } from "@/shared/i18n";
import { logWarn } from "@/shared/log";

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
  | { op: "write"; path: string; content: string; base: string }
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
  notify?: (message: string, tone: ToastTone) => void;
  /** Wraps a mirrored write so the audit says where it came from. */
  withCause?: (fn: () => void) => void;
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
  /**
   * Per path, the content both sessions are known to share: the base of the
   * next three-way merge. It advances only on what arrives, never on what is
   * sent, because a sent change is not yet a common one.
   */
  private readonly shadow = new Map<string, string>();
  /**
   * The content this session had *before* its current change, per path. This is
   * the merge ancestor it offers the peer: the peer's shadow is not usable for
   * that, because a session cannot know whether its own writes ever arrived.
   */
  private readonly observed = new Map<string, string>();
  private conflicts = 0;
  private channel: BroadcastChannel | null = null;
  private relay: { url: string; room: string; token: string; source: EventSource | null } | null = null;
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

  /** How many merges ended with conflict markers. */
  get mergedConflicts(): number {
    return this.conflicts;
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
      logWarn("[aether] linked sessions unavailable", error);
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

  /**
   * Joins a relay room. The relay carries the same messages over HTTP (SSE in,
   * POST out), so two machines can share one workspace without a BroadcastChannel
   * — and without the relay ever understanding the content.
   */
  attachRelay(url: string, room: string, token = ""): string | null {
    const trimmed = url.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//.test(trimmed)) return "The relay URL must be http(s).";
    this.detachRelay();
    this.relay = { url: trimmed, room: room.trim(), token: token.trim(), source: null };
    try {
      const query = new URLSearchParams({ room: this.relay.room });
      if (this.relay.token) query.set("token", this.relay.token);
      const source = new EventSource(`${trimmed}/events?${query.toString()}`);
      source.onmessage = (event) => {
        try {
          this.receive(JSON.parse(event.data) as unknown);
        } catch {
          // A malformed peer message is ignored, like a corrupt broadcast.
        }
      };
      this.relay.source = source;
      this.emitPeers();
      return null;
    } catch (error) {
      this.relay = null;
      return `Could not join the relay: ${(error as Error).message}`;
    }
  }

  detachRelay(): void {
    if (!this.relay) return;
    this.relay.source?.close();
    this.relay = null;
    this.emitPeers();
  }

  get relayUrl(): string | null {
    return this.relay ? `${this.relay.url}/room/${this.relay.room}` : null;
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
    const mirrored = this.applying ? null : this.opFor(change);

    if (change.type === "delete") {
      this.shadow.delete(change.path);
      this.observed.delete(change.path);
    }
    if (change.type === "move" && change.from) {
      const known = this.shadow.get(change.from);
      const seen = this.observed.get(change.from);
      this.shadow.delete(change.from);
      this.observed.delete(change.from);
      if (known !== undefined) this.shadow.set(change.path, known);
      if (seen !== undefined) this.observed.set(change.path, seen);
    }
    if (change.type === "create" || change.type === "update") {
      try {
        this.observed.set(change.path, this.deps.fs.read(change.path));
      } catch {
        // Removed between the event and the read: the delete branch handles it.
      }
    }

    if (mirrored) this.post({ t: "ops", id: this.id, seq: ++this.seq, ops: [mirrored] });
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
      const content = this.deps.fs.read(path);
      // The ancestor we hand the peer: the content we had before this change.
      // `observed` is updated after this call, so it still holds the previous
      // version here.
      const base = this.observed.get(path) ?? this.shadow.get(path) ?? "";
      return { op: "write", path, content, base };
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
      logWarn("[aether] failed to mirror a change", error);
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
          this.applyOp(op, message.id);
          this.mirrored += 1;
        } catch (error) {
          logWarn("[aether] could not mirror a remote change", op, error);
        }
      }
    } finally {
      this.applying = false;
    }
  }

  private applyOp(op: LinkOp, peerId: string): void {
    const apply = (): void => this.applyOpInner(op, peerId);
    if (this.deps.withCause) this.deps.withCause(apply);
    else apply();
  }

  private applyOpInner(op: LinkOp, peerId: string): void {
    switch (op.op) {
      case "write":
        this.applyWrite(op, peerId);
        return;
      case "mkdir":
        if (!this.deps.fs.exists(op.path)) this.deps.fs.mkdir(op.path, { recursive: true });
        return;
      case "remove":
        this.shadow.delete(op.path);
        if (this.deps.fs.exists(op.path)) this.deps.fs.remove(op.path, { recursive: op.recursive });
        return;
      case "move":
        if (this.deps.fs.exists(op.from) && !this.deps.fs.exists(op.to)) {
          const known = this.shadow.get(op.from);
          this.shadow.delete(op.from);
          if (known !== undefined) this.shadow.set(op.to, known);
          this.deps.fs.move(op.from, op.to);
        }
        return;
      default:
        return;
    }
  }

  /**
   * Applies a remote write: fast-forward when this session has nothing of its
   * own, three-way merge when both sides changed the same file.
   */
  private applyWrite(op: Extract<LinkOp, { op: "write" }>, peerId: string): void {
    const { path, content } = op;
    if (!this.deps.fs.exists(path)) {
      this.deps.fs.write(path, content);
      this.shadow.set(path, content);
      return;
    }
    const local = this.deps.fs.read(path);
    if (local === content) {
      this.shadow.set(path, content);
      return;
    }
    const known = this.shadow.get(path);
    if (known !== undefined && local === known) {
      this.deps.fs.write(path, content);
      this.shadow.set(path, content);
      return;
    }
    if (known !== undefined && content === known) return; // nothing new

    // Both sides moved. Order the sides by session id so both windows compute
    // byte-identical text from the same arguments.
    const sides = orderSides(this.id, local, peerId, content);
    const merged = merge3(op.base, sides.local, sides.remote, sides.labels);
    if (merged.text !== local) this.deps.fs.write(path, merged.text);
    this.shadow.set(path, merged.text);

    // The peer computed this merge too *only if* it also had a local edit. When
    // it merely fast-forwarded to the incoming version, it has no way to learn
    // about the merged text — so the merged result is published, with our
    // pre-merge content as its ancestor. Without this, the two windows can hold
    // different bytes after a crossing write, which is the one thing a mirror
    // must never do.
    if (merged.text !== content) {
      this.post({
        t: "ops",
        id: this.id,
        seq: ++this.seq,
        ops: [{ op: "write", path, content: merged.text, base: local }],
      });
    }

    if (!merged.clean) {
      this.conflicts += 1;
      this.deps.notify?.(
        t("Conflicting edits in {path}: both versions kept, markers added.", { path }),
        "warn",
      );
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
