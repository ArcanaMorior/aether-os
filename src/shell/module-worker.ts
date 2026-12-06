/**
 * CPU isolation for modules.
 *
 * A module that runs in the page can be disciplined by capabilities, but not by
 * the clock: one `while (true)` and the tab is gone. So a module may ask to run
 * in a **worker**, where the same capabilities are enforced by the host over
 * RPC, and where a watchdog can terminate it without touching the workspace.
 *
 * Inside the worker there is no DOM, so the module describes its surface as data
 * (see `kernel/surface.ts`) and the host renders it with its own components.
 */
import type { Kernel } from "@/kernel/kernel";
import type { ModuleManifest } from "@/kernel/modules";
import { checkRead, checkWrite } from "@/kernel/module-caps";
import { validateSurface, type SurfaceNode } from "@/kernel/surface";
import { logWarn } from "@/shared/log";

const START_TIMEOUT_MS = 4_000;
const HEARTBEAT_MS = 1_000;
const UNRESPONSIVE_MS = 3_500;
const RPC_TIMEOUT_MS = 3_000;

export interface RpcRequest {
  method: string;
  args: unknown[];
}

export type RpcReply = { ok: true; value: unknown } | { ok: false; error: string };

/**
 * The RPC surface, enforced here and not in the worker. Pure enough to test: the
 * function decides, the host only carries the message.
 */
export function handleRpc(
  fs: Kernel["fs"],
  manifest: ModuleManifest,
  request: RpcRequest,
  query: (source: string) => unknown,
): RpcReply {
  const args = request.args;
  const str = (index: number): string => (typeof args[index] === "string" ? (args[index] as string) : "");

  switch (request.method) {
    case "fs.read": {
      const path = str(0);
      const denied = checkRead(manifest, path);
      return denied.ok ? { ok: true, value: fs.read(path) } : { ok: false, error: denied.reason ?? "denied" };
    }
    case "fs.list": {
      const path = str(0) || "/";
      const denied = checkRead(manifest, path);
      return denied.ok
        ? { ok: true, value: fs.list(path).map((node) => ({ name: node.name, kind: node.kind })) }
        : { ok: false, error: denied.reason ?? "denied" };
    }
    case "fs.exists": {
      const path = str(0);
      const denied = checkRead(manifest, path);
      return denied.ok ? { ok: true, value: fs.exists(path) } : { ok: true, value: false };
    }
    case "fs.stat": {
      const path = str(0);
      const denied = checkRead(manifest, path);
      if (!denied.ok) return { ok: false, error: denied.reason ?? "denied" };
      const node = fs.stat(path);
      return { ok: true, value: node ? { name: node.name, kind: node.kind, updatedAt: node.updatedAt } : null };
    }
    case "fs.write": {
      const path = str(0);
      const denied = checkWrite(manifest, path);
      if (!denied.ok) return { ok: false, error: denied.reason ?? "denied" };
      fs.write(path, str(1), { createParents: true });
      return { ok: true, value: true };
    }
    case "fs.mkdir": {
      const path = str(0);
      const denied = checkWrite(manifest, path);
      if (!denied.ok) return { ok: false, error: denied.reason ?? "denied" };
      fs.mkdir(path, { recursive: true });
      return { ok: true, value: true };
    }
    case "fs.remove": {
      const path = str(0);
      const denied = checkWrite(manifest, path);
      if (!denied.ok) return { ok: false, error: denied.reason ?? "denied" };
      fs.remove(path);
      return { ok: true, value: true };
    }
    case "query":
      return { ok: true, value: query(str(0)) };
    default:
      return { ok: false, error: `Unknown method "${request.method}".` };
  }
}

export interface WorkerHostOptions {
  manifest: ModuleManifest;
  code: string;
  /** For `runtime: "wasm"`: the binary, base64-encoded, as it lives in the file. */
  wasmBase64?: string;
  kernel: Kernel;
  onSurface: (node: SurfaceNode) => void;
  onTitle?: (title: string) => void;
  onNotify?: (message: string, tone: "info" | "warn" | "error" | "success") => void;
  onError: (message: string) => void;
}

/** The bootstrap that runs inside the worker: no DOM, no kernel, RPC only. */
const WORKER_SOURCE = `
let mod = null;
let seq = 0;
const pending = new Map();
const post = (message) => self.postMessage(message);
const rpc = (method, args) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  post({ t: "rpc", id, method, args });
  setTimeout(() => {
    if (pending.delete(id)) reject(new Error("timeout: " + method));
  }, ${RPC_TIMEOUT_MS});
});
const fsApi = {
  read: (path) => rpc("fs.read", [path]),
  list: (path) => rpc("fs.list", [path === undefined ? "/" : path]),
  exists: (path) => rpc("fs.exists", [path]),
  stat: (path) => rpc("fs.stat", [path]),
  write: (path, content) => rpc("fs.write", [path, content]),
  mkdir: (path) => rpc("fs.mkdir", [path]),
  remove: (path) => rpc("fs.remove", [path]),
};
const ctx = {
  kernel: { fs: fsApi },
  params: {},
  query: (source) => rpc("query", [source]),
  render: (surface) => post({ t: "surface", surface }),
  setTitle: (title) => post({ t: "title", title }),
  notify: (message, tone) => post({ t: "notify", message, tone }),
};
self.onmessage = async (event) => {
  const message = event.data;
  if (message.t === "init" && message.wasm) {
    // A WebAssembly module: the worker owns the memory, the module gets the
    // host ABI, and every fs call still goes through the host's capability
    // check. A trap or a spin is the watchdog's problem, as with JS.
    try {
      const binary = atob(String(message.wasm.base64 || ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const pages = Math.max(1, Math.min(512, Number(message.wasm.memoryPages) || 16));
      const memory = new WebAssembly.Memory({ initial: 1, maximum: pages });
      const decode = (ptr, len) => new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
      const module = new WebAssembly.Module(bytes);
      const instance = new WebAssembly.Instance(module, {
        env: {
          memory,
          fs_write: (pathPtr, pathLen, dataPtr, dataLen) => {
            rpc("fs.write", [decode(pathPtr, pathLen), decode(dataPtr, dataLen)])
              .then(() => post({ t: "wasm-log", message: "wrote " + decode(pathPtr, pathLen) }))
              .catch((error) => post({ t: "wasm-log", message: String(error.message || error) }));
            return 0;
          },
          log: (messagePtr, messageLen) => post({ t: "wasm-log", message: decode(messagePtr, messageLen) }),
          render: (jsonPtr, jsonLen) => {
            try {
              post({ t: "surface", surface: JSON.parse(decode(jsonPtr, jsonLen)) });
              return 0;
            } catch (error) {
              post({ t: "wasm-log", message: "render refused: " + String(error.message || error) });
              return -1;
            }
          },
          fs_read: () => -1,
        },
      });
      const entry = String(message.wasm.entry || "run");
      const fn = instance.exports[entry];
      if (typeof fn !== "function") throw new Error('no "' + entry + '" export');
      fn();
      post({ t: "ready" });
    } catch (error) {
      post({ t: "error", message: String((error && error.message) || error) });
    }
    return;
  }
  if (message.t === "init") {
    ctx.params = message.params || {};
    try {
      const blob = new Blob([message.code], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      const imported = await import(url);
      mod = imported.default || imported;
      await mod.mount(ctx);
      post({ t: "ready" });
    } catch (error) {
      post({ t: "error", message: String((error && error.message) || error) });
    }
    return;
  }
  if (message.t === "action") {
    try {
      if (mod && typeof mod.onAction === "function") await mod.onAction(message.action, message.value);
    } catch (error) {
      post({ t: "error", message: String((error && error.message) || error) });
    }
    return;
  }
  if (message.t === "rpc-result") {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error));
    else entry.resolve(message.result);
  }
};
`;

export class WorkerModuleHost {
  private worker: Worker | null = null;
  private blobUrl = "";
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSeen = 0;
  private stopped = false;
  private ready = false;

  constructor(private readonly options: WorkerHostOptions) {}

  start(): void {
    if (this.worker) return;
    const bootstrap = new Blob([WORKER_SOURCE], { type: "text/javascript" });
    this.blobUrl = URL.createObjectURL(bootstrap);
    const worker = new Worker(this.blobUrl, { type: "module" });
    this.worker = worker;
    this.lastSeen = Date.now();

    worker.addEventListener("message", (event) => this.onMessage(event.data));
    worker.addEventListener("error", (event) => {
      this.fail(`Module crashed: ${event.message || "unknown error"}`);
    });

    worker.postMessage({
      t: "init",
      code: this.options.code,
      params: {},
      wasm: this.options.wasmBase64
        ? {
            base64: this.options.wasmBase64,
            entry: this.options.manifest.wasm?.entry,
            memoryPages: this.options.manifest.wasm?.memoryPages,
          }
        : undefined,
    });

    this.startTimer = setTimeout(() => {
      if (this.ready) return;
      this.fail("Module did not start in time (it may be stuck before mount returns).");
    }, START_TIMEOUT_MS);

    this.heartbeat = setInterval(() => {
      if (this.stopped) return;
      if (Date.now() - this.lastSeen > UNRESPONSIVE_MS) {
        // No message for several beats: the worker is spinning. Killing it is
        // the whole point of running it out here.
        this.fail("Module stopped: unresponsive for 3.5s (likely an infinite loop).");
        return;
      }
      this.worker?.postMessage({ t: "ping" });
    }, HEARTBEAT_MS);
  }

  send(action: string, value?: string): void {
    if (this.stopped) return;
    this.worker?.postMessage({ t: "action", action, value });
  }

  dispose(): void {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.startTimer) clearTimeout(this.startTimer);
    this.heartbeat = null;
    this.startTimer = null;
    this.worker?.terminate();
    this.worker = null;
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = "";
  }

  private onMessage(data: unknown): void {
    this.lastSeen = Date.now();
    if (!data || typeof data !== "object") return;
    const message = data as Record<string, unknown>;
    switch (message.t) {
      case "ready":
        this.ready = true;
        if (this.startTimer) clearTimeout(this.startTimer);
        this.startTimer = null;
        return;
      case "surface": {
        const surface = validateSurface(message.surface);
        if (!surface.ok) {
          this.fail(surface.error);
          return;
        }
        this.options.onSurface(surface.node);
        return;
      }
      case "title":
        if (typeof message.title === "string") this.options.onTitle?.(message.title);
        return;
      case "notify": {
        const tone = message.tone;
        const allowed = tone === "warn" || tone === "error" || tone === "success" ? tone : "info";
        if (typeof message.message === "string") this.options.onNotify?.(message.message, allowed);
        return;
      }
      case "error":
        this.fail(String(message.message ?? "Module error"));
        return;
      case "wasm-log":
        if (typeof message.message === "string") this.options.onNotify?.(message.message, "info");
        return;
      case "rpc": {
        const id = typeof message.id === "number" ? message.id : 0;
        const method = typeof message.method === "string" ? message.method : "";
        const args = Array.isArray(message.args) ? message.args : [];
        const reply = handleRpc(
          this.options.kernel.fs,
          this.options.manifest,
          { method, args },
          (source) => this.options.kernel.index.search(source, 20),
        );
        this.worker?.postMessage(
          reply.ok
            ? { t: "rpc-result", id, result: reply.value }
            : { t: "rpc-result", id, error: reply.error },
        );
        return;
      }
      default:
        return;
    }
  }

  private fail(message: string): void {
    if (this.stopped) return;
    logWarn(`[aether] ${this.options.manifest.name}: ${message}`);
    this.dispose();
    this.options.onError(message);
  }
}
