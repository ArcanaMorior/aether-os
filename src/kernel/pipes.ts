import type {
  PipeEnvelope,
  PipeKind,
  PipeLink,
  PipePort,
  PipePortDef,
  PipeState,
} from "@/shared/types";
import { parseTransform, applyTransform, type PipeOp } from "./pipe-ops";
import { uid } from "@/shared/util";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";

interface AppIdentity {
  id: string;
  name: string;
}

interface OutputRecord {
  port: PipePort;
}

interface InputRecord {
  port: PipePort;
  handler: (envelope: PipeEnvelope) => void;
}

const PREVIEW_LIMIT = 180;
const MAX_CASCADE_DEPTH = 8;

/**
 * Typed, synchronous channels between live modules. An output caches its last
 * value so a link created later immediately receives current state.
 */
export class PipeHub {
  private outputs = new Map<string, OutputRecord>();
  private inputs = new Map<string, InputRecord>();
  private links = new Map<string, PipeLink>();
  private compiled = new Map<string, PipeOp[]>();
  /** Listeners on every publish, whether or not a link exists for it. */
  private readonly taps = new Set<(fromKey: string, envelope: PipeEnvelope) => void>();
  private latest = new Map<string, PipeEnvelope>();
  private depth = 0;

  constructor(
    private readonly bus: EventBus<KernelEventMap>,
    private readonly now: () => number = Date.now,
  ) {}

  declareOutput(app: AppIdentity, def: PipePortDef): (value: unknown) => void {
    const key = portKey(app.id, "out", def.id);
    const port: PipePort = {
      ...def,
      key,
      appId: app.id,
      appName: app.name,
      direction: "out",
    };
    this.outputs.set(key, { port });
    this.emitChange();
    return (value: unknown) => this.publish(key, value);
  }

  declareInput(
    app: AppIdentity,
    def: PipePortDef,
    handler: (envelope: PipeEnvelope) => void,
  ): () => void {
    const key = portKey(app.id, "in", def.id);
    const port: PipePort = {
      ...def,
      key,
      appId: app.id,
      appName: app.name,
      direction: "in",
    };
    this.inputs.set(key, { port, handler });
    this.emitChange();
    return () => {
      this.inputs.delete(key);
      this.removeLinksFor(key);
      this.emitChange();
    };
  }

  /**
   * Observes every published value. This is what makes a live recipe work with
   * its target module closed: it needs the source, not a wire.
   */
  tapOutputs(listener: (fromKey: string, envelope: PipeEnvelope) => void): () => void {
    this.taps.add(listener);
    return () => this.taps.delete(listener);
  }

  removeApp(appId: string): void {
    let changed = false;
    for (const key of [...this.outputs.keys()]) {
      if (this.outputs.get(key)?.port.appId === appId) {
        this.outputs.delete(key);
        this.latest.delete(key);
        changed = true;
      }
    }
    for (const key of [...this.inputs.keys()]) {
      if (this.inputs.get(key)?.port.appId === appId) {
        this.inputs.delete(key);
        changed = true;
      }
    }
    for (const id of [...this.links.keys()]) {
      const link = this.links.get(id);
      if (link && (appOfKey(link.from) === appId || appOfKey(link.to) === appId)) {
        this.links.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitChange();
  }

  connect(fromKey: string, toKey: string): PipeLink | string {
    const output = this.outputs.get(fromKey);
    const input = this.inputs.get(toKey);
    if (!output) return "Source output is no longer available.";
    if (!input) return "Target input is no longer available.";
    if (appOfKey(fromKey) === appOfKey(toKey)) {
      return "Connect two different modules; a module cannot pipe into itself.";
    }
    if (output.port.kind !== input.port.kind && output.port.kind !== "json") {
      return `Kind mismatch: ${output.port.kind} → ${input.port.kind}.`;
    }
    for (const link of this.links.values()) {
      if (link.from === fromKey && link.to === toKey) return "These ports are already linked.";
    }
    const link: PipeLink = {
      id: uid("pipe"),
      from: fromKey,
      to: toKey,
      createdAt: this.now(),
      lastAt: null,
      lastPreview: "",
      transform: "",
    };
    this.links.set(link.id, link);
    this.emitChange();
    const cached = this.latest.get(fromKey);
    if (cached) this.deliver(link, cached);
    return link;
  }

  /**
   * Sets the operator chain of a live link. Invalid sources are rejected whole
   * and the previous chain stays in place; a valid one replays the cached
   * envelope so the target immediately shows the filtered value.
   */
  setTransform(linkId: string, source: string): string | null {
    const link = this.links.get(linkId);
    if (!link) return "This link is gone.";
    const parsed = parseTransform(source);
    if (!parsed.ok) return parsed.errors.join("; ");
    link.transform = parsed.source;
    if (parsed.ops.length === 0) this.compiled.delete(linkId);
    else this.compiled.set(linkId, parsed.ops);
    this.emitChange();
    const cached = this.latest.get(link.from);
    if (cached) this.deliver(link, cached);
    return null;
  }

  disconnect(linkId: string): boolean {
    this.compiled.delete(linkId);
    const removed = this.links.delete(linkId);
    if (removed) this.emitChange();
    return removed;
  }

  getState(): PipeState {
    const outputs = [...this.outputs.values()].map((record) => ({ ...record.port }));
    const inputs = [...this.inputs.values()].map((record) => ({ ...record.port }));
    const links = [...this.links.values()].map((link) => ({ ...link }));
    return { outputs, inputs, links };
  }

  port(key: string): PipePort | undefined {
    return this.outputs.get(key)?.port ?? this.inputs.get(key)?.port;
  }

  latestValue(fromKey: string): PipeEnvelope | undefined {
    return this.latest.get(fromKey);
  }

  reset(): void {
    const hadLinks = this.links.size > 0;
    this.links.clear();
    this.compiled.clear();
    this.latest.clear();
    if (hadLinks) this.emitChange();
  }

  private publish(fromKey: string, value: unknown): void {
    const output = this.outputs.get(fromKey);
    if (!output) return;
    if (this.depth >= MAX_CASCADE_DEPTH) {
      this.bus.emit("toast", {
        id: uid("toast"),
        message: "Pipe cascade stopped after 8 hops; check for a loop.",
        tone: "warn",
      });
      return;
    }
    const envelope: PipeEnvelope = {
      kind: output.port.kind,
      value,
      preview: previewOf(value),
      fromApp: output.port.appName,
      fromPort: output.port.name,
      at: this.now(),
    };
    this.latest.set(fromKey, envelope);
    for (const tap of [...this.taps]) {
      try {
        tap(fromKey, envelope);
      } catch (error) {
        console.error("[aether] a pipe tap failed", error);
      }
    }
    this.depth += 1;
    try {
      for (const link of this.links.values()) {
        if (link.from === fromKey) this.deliver(link, envelope);
      }
    } finally {
      this.depth -= 1;
    }
  }

  private deliver(link: PipeLink, envelope: PipeEnvelope): void {
    const input = this.inputs.get(link.to);
    if (!input) {
      this.links.delete(link.id);
      this.compiled.delete(link.id);
      this.emitChange();
      return;
    }
    const ops = this.compiled.get(link.id);
    let payload = envelope;
    if (ops && ops.length > 0) {
      const text =
        typeof envelope.value === "string"
          ? envelope.value
          : envelope.preview;
      const result = applyTransform(ops, text);
      link.lastAt = this.now();
      if (result === null) {
        // Dropped on purpose: the target is not told the value "became empty".
        link.filtered = true;
        link.lastPreview = "— filtered —";
        return;
      }
      link.filtered = false;
      payload = {
        ...envelope,
        kind: "text",
        value: result,
        preview: previewOf(result),
      };
      link.lastPreview = payload.preview;
    } else {
      link.lastAt = this.now();
      link.filtered = false;
      link.lastPreview = envelope.preview;
    }
    try {
      input.handler(payload);
      this.bus.emit("pipe:data", { link: { ...link }, envelope: payload });
    } catch (error) {
      console.error(`[aether] pipe input ${link.to} failed`, error);
      this.bus.emit("toast", {
        id: uid("toast"),
        message: `Pipe failed: ${(error as Error).message}`,
        tone: "error",
      });
    }
  }

  private removeLinksFor(key: string): void {
    for (const id of [...this.links.keys()]) {
      const link = this.links.get(id);
      if (link && (link.from === key || link.to === key)) this.links.delete(id);
    }
  }

  private emitChange(): void {
    this.bus.emit("pipe:change", this.getState());
  }
}

export function portKey(appId: string, direction: "out" | "in", id: string): string {
  return `${appId}::${direction}::${id}`;
}

function appOfKey(key: string): string {
  return key.split("::")[0] ?? "";
}

export function pipeKindLabel(kind: PipeKind): string {
  switch (kind) {
    case "text":
      return "TEXT";
    case "number":
      return "NUMBER";
    case "json":
      return "JSON";
    case "path":
      return "PATH";
    case "log":
      return "LOG";
    default: {
      // Exhaustive by construction: a new kind must be labelled here.
      const unreachable: never = kind;
      return String(unreachable).toUpperCase();
    }
  }
}

function previewOf(value: unknown): string {
  let text: string;
  if (typeof value === "string") text = value;
  else if (typeof value === "number" || typeof value === "boolean") text = String(value);
  else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= PREVIEW_LIMIT) return text;
  return `${text.slice(0, PREVIEW_LIMIT - 1)}…`;
}
