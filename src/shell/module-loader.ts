/**
 * Loading an installed module.
 *
 * The file lives in the workspace; the code is imported from a blob URL and the
 * context it receives is a **guarded** one: the filesystem is filtered by the
 * declared capabilities, pipes and commands are only present if granted, and the
 * kernel object is a facade, not the kernel. A module that reaches outside its
 * declaration throws in its own panel, and writes nothing.
 */
import type { AppContext, AppModule } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import { moduleBody, type InstalledModule, type ModuleManifest } from "@/kernel/modules";
import { verifyModule, type VerifyResult } from "@/kernel/signing";
import { el } from "@/design/dom";
import { renderSurface } from "./surface-view";
import { WorkerModuleHost } from "./module-worker";

/** The subset of the filesystem a module is allowed to touch. */
export function guardFs(fs: Kernel["fs"], manifest: ModuleManifest): Kernel["fs"] {
  const read = (path: string): string => {
    const decision = check(manifest, "read", path);
    if (decision) throw new Error(decision);
    return fs.read(path);
  };
  // SAFETY: the facade is typed as the real filesystem so a module can be
  // written against the normal API, but every member that mutates or reads is
  // either filtered or absent. A missing member throws TypeError inside the
  // module's own panel, which is exactly where that failure belongs.
  return {
    read,
    list: (path?: string) => {
      const decision = check(manifest, "read", path ?? "/");
      if (decision) throw new Error(decision);
      return fs.list(path);
    },
    stat: (path: string) => {
      const decision = check(manifest, "read", path);
      if (decision) throw new Error(decision);
      return fs.stat(path);
    },
    exists: (path: string) => (check(manifest, "read", path) ? false : fs.exists(path)),
    write: (path: string, content: string, options?: { createParents?: boolean }) => {
      const decision = check(manifest, "write", path);
      if (decision) throw new Error(decision);
      return fs.write(path, content, options);
    },
    mkdir: (path: string, options?: { recursive?: boolean }) => {
      const decision = check(manifest, "write", path);
      if (decision) throw new Error(decision);
      return fs.mkdir(path, options);
    },
    remove: (path: string, options?: { recursive?: boolean }) => {
      const decision = check(manifest, "write", path);
      if (decision) throw new Error(decision);
      return fs.remove(path, options);
    },
  } as unknown as Kernel["fs"];
}

function check(manifest: ModuleManifest, kind: "read" | "write", path: string): string | null {
  const list =
    kind === "read" ? manifest.capabilities?.fsRead ?? [] : manifest.capabilities?.fsWrite ?? [];
  if (list.includes("*")) return null;
  if (list.some((pattern) => matches(pattern, path))) return null;
  return `"${manifest.name}" has no ${kind} capability for ${path}`;
}

/** Local path matching, kept in step with the kernel's rules. */
function matches(pattern: string, path: string): boolean {
  const escaped = pattern
    .split("")
    .map((char) => (char === "*" ? "*" : char.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("")
    .replace(/\/\*\*$/g, "\u0002")
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, "(?:.*/)?")
    .replace(/\u0001/g, ".*")
    // `?` is substituted before the group below is inserted, or the `?` inside
    // that group would be rewritten into a character class.
    .replace(/\?/g, "[^/]")
    .replace(/\u0002/g, "(?:/.*)?");
  try {
    return new RegExp(`^${escaped}$`).test(path);
  } catch {
    return false;
  }
}

/** A context with only what the manifest allows. */
export function guardedContext(base: AppContext, manifest: ModuleManifest): AppContext {
  const denied = (what: string) => () => {
    throw new Error(`"${manifest.name}" has no ${what} capability`);
  };
  // SAFETY: the facade is typed as the kernel so modules compile against the
  // normal API, while every member that could reach past the grant is either
  // filtered (fs) or replaced by a thrower. Anything left undefined fails loudly
  // inside the module's own panel, never inside the kernel.
  const facade = {
    ...base.kernel,
    fs: guardFs(base.kernel.fs, manifest),
    // Everything a module could use to reach past its grant is absent: the bus,
    // the process manager, the recipe book, the history.
    bus: { on: denied("event"), tap: denied("event") },
    intents: { register: denied("command") },
    processes: undefined,
    history: undefined,
    recipes: undefined,
    rules: undefined,
    capabilities: undefined,
    audit: undefined,
    index: undefined,
    launcher: undefined,
  } as unknown as Kernel;

  return {
    ...base,
    kernel: facade,
    pipes: manifest.capabilities?.pipes
      ? base.pipes
      : {
          output: denied("pipe"),
          input: denied("pipe"),
        },
    commands: manifest.capabilities?.commands
      ? base.commands
      : { register: denied("command") },
  };
}

export interface LoadedModule {
  mount: (ctx: AppContext) => void | (() => void);
}

/** Imports the source from a blob URL: no eval, a real ES module. */
export async function importModuleSource(source: string): Promise<LoadedModule> {
  const blob = new Blob([source], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  try {
    const imported: unknown = await import(/* @vite-ignore */ url);
    const candidate = imported as { default?: unknown };
    const exported = candidate.default ?? imported;
    if (!exported || typeof (exported as LoadedModule).mount !== "function") {
      throw new Error("The module does not export { mount(ctx) }.");
    }
    return exported as LoadedModule;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * An isolated module: it runs in a worker, so it cannot block the tab and it
 * cannot touch the DOM. Its surface arrives as data and the host renders it.
 */
function mountIsolated(kernel: Kernel, installed: InstalledModule, ctx: AppContext): () => void {
  const body = el("div", { className: "surface-host" });
  const errorPanel = el("div", { className: "surface-error", attrs: { hidden: true } });
  ctx.root.append(body, errorPanel);


  const source = kernel.fs.read(installed.path);
  const code = source.slice(Math.max(0, source.indexOf("*/") + 2));
  // A wasm module carries its binary as base64 in the same file: the VFS is
  // text, and one file keeps install, export and bundling identical.
  const wasmMatch = /export const wasm = "([A-Za-z0-9+/=]+)"/.exec(code);
  const host = new WorkerModuleHost({
    manifest: installed.manifest,
    code,
    wasmBase64: installed.manifest.runtime === "wasm" ? wasmMatch?.[1] : undefined,
    kernel,
    onSurface: (node) => renderSurface(body, node, { action: (action, value) => host.send(action, value) }),
    onTitle: (title) => ctx.setTitle(title),
    onNotify: (message, tone) => ctx.notify(message, tone),
    onError: (message) => {
      body.replaceChildren();
      errorPanel.hidden = false;
      errorPanel.textContent = message;
      ctx.notify(`${installed.manifest.name}: ${message}`, "error");
    },
  });

  // Start only when the signature, if there is one, holds. A tampered module is
  // never executed, not even for a moment.
  if (installed.manifest.signedBy) {
    void verifyInstalled(kernel, installed).then((result) => {
      if (result.ok) {
        host.start();
        return;
      }
      errorPanel.hidden = false;
      errorPanel.textContent = result.reason ?? "Signature check failed.";
      ctx.notify(`${installed.manifest.name}: ${result.reason}`, "error");
    });
  } else {
    host.start();
  }
  return () => host.dispose();
}

/** Checks the publisher's signature, when there is one to check. */
export async function verifyInstalled(kernel: Kernel, installed: InstalledModule): Promise<VerifyResult> {
  const raw = kernel.fs.read(installed.path);
  if (!installed.manifest.signedBy) return { ok: false, reason: "The module is not signed." };
  return verifyModule(moduleBody(raw), installed.manifest.signedBy);
}

/** The AppModule the kernel registers for an installed module. */
export function moduleApp(kernel: Kernel, installed: InstalledModule): { mount: AppModule["mount"] } {
  return {
    mount: (ctx) => {
      // `wasm` is the worker runtime with a different program inside.
      if (installed.manifest.runtime === "worker" || installed.manifest.runtime === "wasm") {
        return mountIsolated(kernel, installed, ctx);
      }
      const source = kernel.fs.read(installed.path);
      const inner = { ctx: guardedContext(ctx, installed.manifest) };
      let cleanup: (() => void) | undefined;

      // The import is async; the stage tolerates that the mount returns early.
      // A signed module is verified first: a mismatch means it never runs.
      void (async () => {
        if (installed.manifest.signedBy) {
          const result = await verifyInstalled(kernel, installed);
          if (!result.ok) {
            const panel = el("div", { className: "surface-error", text: result.reason ?? "Signature check failed." });
            ctx.root.append(panel);
            ctx.notify(`${installed.manifest.name}: ${result.reason}`, "error");
            return;
          }
        }
        const loaded = await importModuleSource(source.slice(source.indexOf("*/") + 2));
        cleanup = loaded.mount(inner.ctx) ?? undefined;
      })().catch((error: unknown) => {
        ctx.notify(`${installed.manifest.name} failed to load: ${(error as Error).message}`, "error");
      });
      return () => cleanup?.();
    },
  };
}
