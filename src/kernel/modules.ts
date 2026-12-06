/**
 * Installable modules: the difference between an application and a platform.
 *
 * A module is a single file with a JSON manifest in a block comment, so it is
 * data — it lives in the workspace, exports in a bundle, appears in the timeline,
 * and can be mounted from a folder like anything else:
 *
 *     /* aether-module: {"id":"kanban","name":"Kanban","capabilities":{...}} *\/
 *     export default { mount(ctx) { ... } };
 *
 * What a module may touch is declared, not assumed: reads and writes are path
 * patterns, pipes and commands are booleans. The kernel enforces the declaration
 * at the boundary, so a module that reaches outside its grant fails loudly
 * instead of quietly succeeding.
 */
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";
import type { ModuleSignature } from "./signing";

export const MODULES_DIR = "/system/modules";
export const MODULE_REGISTRY = "/system/modules.json";
export const MODULE_HEADER = /^\s*\/\*\s*aether-module:\s*(\{[\s\S]*?\})\s*\*\/\s*/;

export interface ModuleCapabilities {
  /** Path patterns this module may read. Omitted means none. */
  fsRead?: string[];
  /** Path patterns this module may write. Omitted means none. */
  fsWrite?: string[];
  /** May it declare pipe ports? */
  pipes?: boolean;
  /** May it register intent-bar commands? */
  commands?: boolean;
}

export interface ModuleManifest {
  id: string;
  name: string;
  tagline?: string;
  glyph?: string;
  version?: string;
  /**
   * `page` (default) draws its own DOM with a filtered filesystem; `worker` runs
   * in a separate thread, gets no DOM at all, and describes its surface as data.
   */
  runtime?: "page" | "worker" | "wasm";
  /** For `runtime: "wasm"`: which export to call and how many pages it may use. */
  wasm?: { entry?: string; memoryPages?: number };
  /** Present when the publisher signed the body. Verified before mounting. */
  signedBy?: Partial<ModuleSignature>;
  capabilities?: ModuleCapabilities;
}

export interface InstalledModule {
  manifest: ModuleManifest;
  enabled: boolean;
  path: string;
  bytes: number;
  installedAt: number;
  /** Where the file came from, when it was installed from a URL. */
  origin?: string;
}

export type ManifestParse =
  | { ok: true; manifest: ModuleManifest; source: string }
  | { ok: false; error: string };

const ID = /^[a-z][a-z0-9-]{1,31}$/;

function isText(value: unknown): value is string {
  return Object.prototype.toString.call(value) === "[object String]";
}

function patterns(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((item): item is string => isText(item) && item.trim().length > 0);
  return list.length > 0 ? list : undefined;
}

/** Reads the manifest out of a module file. Nothing is imported yet. */
export function parseModule(raw: string): ManifestParse {
  const match = MODULE_HEADER.exec(raw);
  if (!match) return { ok: false, error: "The file has no `aether-module: {...}` header." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1] ?? "{}");
  } catch {
    return { ok: false, error: "The manifest header is not valid JSON." };
  }
  if (!parsed || Object.prototype.toString.call(parsed) !== "[object Object]") {
    return { ok: false, error: "The manifest must be an object." };
  }
  const candidate = parsed as Record<string, unknown>;
  if (!isText(candidate.id) || !ID.test(candidate.id)) {
    return { ok: false, error: "The module needs an id like `kanban` (kebab-case)." };
  }
  if (!isText(candidate.name) || candidate.name.trim().length === 0) {
    return { ok: false, error: "The module needs a name." };
  }
  const caps = candidate.capabilities as Record<string, unknown> | undefined;
  const capabilities: ModuleCapabilities = {
    fsRead: patterns(caps?.fsRead),
    fsWrite: patterns(caps?.fsWrite),
    pipes: caps?.pipes === true,
    commands: caps?.commands === true,
  };
  const manifest: ModuleManifest = {
    id: candidate.id,
    name: candidate.name.trim().slice(0, 40),
    tagline: isText(candidate.tagline) ? candidate.tagline.slice(0, 120) : undefined,
    glyph: isText(candidate.glyph) ? candidate.glyph : "spark",
    version: isText(candidate.version) ? candidate.version : "0.0.1",
    runtime:
      candidate.runtime === "worker" ? "worker" : candidate.runtime === "wasm" ? "wasm" : "page",
    signedBy:
      candidate.signedBy && Object.prototype.toString.call(candidate.signedBy) === "[object Object]"
        ? (candidate.signedBy as Partial<ModuleSignature>)
        : undefined,
    wasm:
      candidate.wasm && Object.prototype.toString.call(candidate.wasm) === "[object Object]"
        ? {
            entry: isText((candidate.wasm as { entry?: unknown }).entry)
              ? ((candidate.wasm as { entry?: string }).entry as string).slice(0, 40)
              : undefined,
            memoryPages: Number((candidate.wasm as { memoryPages?: unknown }).memoryPages) || undefined,
          }
        : undefined,
    capabilities,
  };
  return { ok: true, manifest, source: raw.slice(match[0].length) };
}

/** The signed surface: everything after the manifest header. */
export function moduleBody(raw: string): string {
  const match = MODULE_HEADER.exec(raw);
  return match ? raw.slice(match[0].length) : raw;
}

export function modulePath(id: string): string {
  return `${MODULES_DIR}/${id}.js`;
}

interface RegistryFile {
  disabled?: string[];
  installedAt?: Record<string, number>;
  origins?: Record<string, string>;
}

export class ModuleRegistry {
  private readonly installed = new Map<string, InstalledModule>();

  constructor(private readonly fs: VirtualFileSystem) {}

  list(): InstalledModule[] {
    return [...this.installed.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }

  get(id: string): InstalledModule | undefined {
    return this.installed.get(id);
  }

  /** Scans `/system/modules/*.js` and the enabled registry. */
  load(): void {
    this.installed.clear();
    let entries: Array<{ name: string; kind: string }> = [];
    try {
      entries = this.fs.exists(MODULES_DIR) ? this.fs.list(MODULES_DIR) : [];
    } catch {
      entries = [];
    }
    const registry = this.readRegistry();
    for (const entry of entries) {
      if (entry.kind !== "file" || !entry.name.endsWith(".js")) continue;
      const path = `${MODULES_DIR}/${entry.name}`;
      try {
        const parsed = parseModule(this.fs.read(path));
        if (!parsed.ok) {
          logWarn(`[aether] module ${entry.name} ignored: ${parsed.error}`);
          continue;
        }
        this.installed.set(parsed.manifest.id, {
          manifest: parsed.manifest,
          enabled: !(registry.disabled ?? []).includes(parsed.manifest.id),
          path,
          bytes: this.fs.read(path).length,
          installedAt: registry.installedAt?.[parsed.manifest.id] ?? 0,
          origin: registry.origins?.[parsed.manifest.id],
        });
      } catch (error) {
        logWarn(`[aether] module ${entry.name} could not be read`, error);
      }
    }
  }

  /** Writes the file. Parsing happened first; nothing is imported yet. */
  install(manifest: ModuleManifest, source: string, origin?: string): InstalledModule {
    const path = modulePath(manifest.id);
    this.fs.write(path, source, { createParents: true });
    const installedAt = Date.now();
    const record: InstalledModule = {
      manifest,
      enabled: true,
      path,
      bytes: source.length,
      installedAt,
      origin,
    };
    this.installed.set(manifest.id, record);
    this.writeRegistry();
    return record;
  }

  setEnabled(id: string, enabled: boolean): boolean {
    const module = this.installed.get(id);
    if (!module) return false;
    module.enabled = enabled;
    this.writeRegistry();
    return true;
  }

  remove(id: string): boolean {
    const module = this.installed.get(id);
    if (!module) return false;
    try {
      this.fs.remove(module.path);
    } catch (error) {
      logWarn("[aether] could not remove a module file", error);
    }
    this.installed.delete(id);
    this.writeRegistry();
    return true;
  }

  private readRegistry(): RegistryFile {
    if (!this.fs.exists(MODULE_REGISTRY)) return {};
    try {
      const parsed: unknown = JSON.parse(this.fs.read(MODULE_REGISTRY));
      return parsed && Object.prototype.toString.call(parsed) === "[object Object]" ? (parsed as RegistryFile) : {};
    } catch {
      return {};
    }
  }

  private writeRegistry(): void {
    const registry: RegistryFile = {
      disabled: this.list().filter((module) => !module.enabled).map((module) => module.manifest.id),
      installedAt: Object.fromEntries(this.list().map((module) => [module.manifest.id, module.installedAt])),
      origins: Object.fromEntries(
        this.list()
          .filter((module) => module.origin)
          .map((module) => [module.manifest.id, module.origin ?? ""]),
      ),
    };
    try {
      this.fs.write(MODULE_REGISTRY, JSON.stringify(registry, null, 2), { createParents: true });
    } catch (error) {
      logWarn("[aether] could not save the module registry", error);
    }
  }
}
