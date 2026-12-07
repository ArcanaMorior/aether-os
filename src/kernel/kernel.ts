import type { KeyValueStore } from "@/shared/storage";
import type { FsChange, ProcessRecord, Settings, ToastTone } from "@/shared/types";
import { DEFAULT_SETTINGS, WORKSPACE_MODES } from "@/shared/types";
import { formatRelative, uid } from "@/shared/util";
import type { AppDefinition } from "./apps";
import { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";
import { History } from "./history";
import { IntentRegistry } from "./intents";
import { SessionLink, type LinkOptions } from "./link";
import {
  parsePersisted,
  serializePersisted,
  STATE_KEY,
  STATE_SCHEMA,
  type PersistedSession,
  type PersistedState,
} from "./persistence";
import { PipeHub } from "./pipes";
import { RecipeBook } from "./recipes";
import { RuleBook, type Rule, type RuleContext } from "./rules";
import { WorkspaceIndex } from "./query";
import type { Lens } from "./lenses";
import { AuditLog, type Cause } from "./audit";
import { CapabilityBook } from "./capabilities";
import { ModuleRegistry } from "./modules";
import { LensBook } from "./lenses";
import { BlobStore } from "./blobs";
import { ProcessManager } from "./processes";
import { seedWorkspace } from "./seed";
import { applyPreset as applyPresetContent, type Preset, type PresetApplyResult } from "./presets";
import { mediaOf, VirtualFileSystem, type VfsSnapshot } from "./vfs";
import { t } from "@/shared/i18n";
import { logError, logWarn } from "@/shared/log";

export { STATE_SCHEMA, STATE_KEY };
export const AETHER_VERSION = "0.1.0";

const THEME_ALIASES: Record<string, Settings["theme"]> = {
  dark: "dark",
  light: "light",
  system: "system",
  scuro: "dark",
  chiaro: "light",
  sistema: "system",
};

const MODE_ALIASES: Record<string, Settings["mode"]> = {
  deep: "deep",
  command: "command",
  canvas: "canvas",
  profondo: "deep",
  comando: "command",
  tavolo: "canvas",
};

export type WorkspaceImportResult =
  | { ok: true; nodes: number; modules: number }
  | { ok: false; error: string };

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface KernelOptions {
  storage?: KeyValueStore | null;
  now?: () => number;
  /** Linked sessions: pass `false` to keep this kernel isolated. */
  link?: LinkOptions | false;
}

const SAVE_DEBOUNCE_MS = 300;

/**
 * The kernel owns state and rules; it never touches the DOM. Apps are
 * registered here, processes live here, and the shell merely renders events.
 */
export class Kernel {
  readonly bus = new EventBus<KernelEventMap>();
  readonly fs: VirtualFileSystem;
  readonly processes: ProcessManager;
  readonly intents = new IntentRegistry();
  readonly pipes: PipeHub;
  readonly history: History;
  readonly recipes: RecipeBook;
  readonly rules: RuleBook;
  /** Query index over the workspace; answers `tag:`, `state:`, `since:`. */
  readonly index: WorkspaceIndex;
  /** Every write with its cause: the answer to "why did this change?". */
  readonly audit = new AuditLog();
  /** Who may write where: `/system/capabilities.json`. */
  readonly capabilities: CapabilityBook;
  /** Installed, third-party modules: the platform part. */
  readonly modules: ModuleRegistry;
  /** Queries pinned to the stage: `tag:#oggi` kept in view. */
  readonly lenses: LensBook;
  /** Content-addressed bytes: images, PDFs, archives — the text VFS cannot hold them. */
  readonly blobs: BlobStore;
  readonly link: SessionLink;
  readonly startedAt: number;

  private readonly now: () => number;
  private readonly storage: KeyValueStore | null;
  private readonly apps = new Map<string, AppDefinition>();
  private settingsState: Settings = { ...DEFAULT_SETTINGS };
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private booted = false;
  private builtinsRegistered = false;
  private pendingSession: PersistedSession | null = null;
  private persistBlocked: "future" | null = null;
  private readonly persistNotices = new Set<string>();
  /** Last output of each live recipe: what the flows dock renders. */
  private readonly liveOutput = new Map<string, { preview: string; at: number; filtered: boolean }>();

  constructor(options: KernelOptions = {}) {
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    this.storage = options.storage ?? null;
    this.fs = new VirtualFileSystem(this.bus, { now: this.now });
    this.processes = new ProcessManager(this.bus, this.now);
    this.pipes = new PipeHub(this.bus, this.now);
    this.history = new History({
      fs: this.fs,
      bus: this.bus,
      now: this.now,
      getSettings: () => this.settingsState,
      applySettings: (settings) => this.setSettings(settings),
    });

    this.recipes = new RecipeBook(this.fs, () => {
      this.bus.emit("recipes:change", {
        count: this.recipes.list().length,
        live: this.recipes.liveRecipes().length,
      });
    });
    this.index = new WorkspaceIndex(this.fs, this.now);
    this.capabilities = new CapabilityBook(this.fs);
    this.modules = new ModuleRegistry(this.fs);
    this.blobs = new BlobStore(this.fs);
    this.lenses = new LensBook(this.fs, () => {
      this.bus.emit("lenses:change", { count: this.lenses.list().length });
    });
    this.rules = new RuleBook(this.fs, () => {
      this.bus.emit("rules:change", {
        count: this.rules.list().length,
        enabled: this.rules.enabledRules().length,
      });
    });

    this.link = new SessionLink(
      {
        bus: this.bus,
        fs: this.fs,
        setSettings: (patch) => this.setSettings(patch),
        notify: (message, tone) => this.notify(message, tone),
        withCause: (fn) => this.withCause({ source: "link" }, fn),
        now: this.now,
      },
      options.link === false ? { enabled: false } : options.link,
    );

    this.bus.on("fs:change", (change) => {
      const bytes = (() => {
        try {
          const node = this.fs.stat(change.path);
          return node && node.kind === "file" ? node.content.length : 0;
        } catch {
          return 0;
        }
      })();
      const entry = this.audit.record({
        at: this.now(),
        path: change.path,
        kind: change.type,
        bytes,
        cause: { ...this.cause },
      });
      this.bus.emit("audit:write", { entry });
      this.scheduleIndex(change.path);
      this.scheduleSave();
      const described = describeFsChange(change);
      if (described) this.history.schedule(described.label, described.kind);
    });
    this.bus.on("process:spawn", () => this.scheduleSave());
    this.bus.on("process:focus", () => this.scheduleSave());
    this.bus.on("process:state", () => this.scheduleSave());
    this.bus.on("process:close", () => this.scheduleSave());
    this.bus.on("settings:change", () => this.scheduleSave());
  }

  get settings(): Settings {
    return this.settingsState;
  }

  get activeAppId(): string | null {
    return this.processes.activeAppId;
  }

  get uptimeMs(): number {
    return this.now() - this.startedAt;
  }

  /** The kernel's clock: one source of time, and injectable in tests. */
  time(): number {
    return this.now();
  }

  /** Hydrate persisted state (or seed) and publish built-in intents. */
  private cause: Cause = { source: "user" };
  private indexTimer: ReturnType<typeof setTimeout> | undefined;
  private indexPath = "";

  /** Re-indexes the file that changed, once the editing burst is over. */
  private scheduleIndex(path: string): void {
    this.indexPath = path;
    if (this.indexTimer !== undefined) clearTimeout(this.indexTimer);
    this.indexTimer = setTimeout(() => {
      this.indexTimer = undefined;
      this.index.touch(this.indexPath);
      // Queries refresh on the index, not on the file: announce the update so a
      // lens re-runs when its answers actually changed.
      this.bus.emit("index:update", { path: this.indexPath });
    }, 500);
  }

  boot(): void {
    const restored = this.readState();
    if (restored) {
      try {
        this.fs.hydrate(restored.vfs);
        this.settingsState = sanitizeSettings(restored.settings);
        this.pendingSession = sanitizeSession(restored.session);
      } catch (error) {
        logWarn("[aether] persisted state is invalid; seeding a fresh workspace", error);
        this.seedFresh();
      }
    } else {
      this.seedFresh();
    }

    this.recipes.load();
    this.rules.load();
    this.capabilities.load();
    this.modules.load();
    this.lenses.load();
    this.index.schedule();
    this.registerBuiltins();
    this.history.reset(t("Workspace ready"));
    this.booted = true;
    this.bus.emit("kernel:ready", {
      nodes: this.fs.nodeCount,
      apps: this.apps.size,
    });
    // After boot: seeding traffic must never be mirrored to another session.
    this.link.start();
  }

  /** Re-open the previous session. Returns how many modules were restored. */
  restoreSession(): number {
    const session = this.pendingSession;
    this.pendingSession = null;
    if (!session) return 0;
    let restored = 0;
    for (const appId of session.openApps) {
      if (!this.apps.has(appId)) continue;
      this.launch(appId);
      restored += 1;
    }
    if (session.activeApp && this.processes.get(session.activeApp)) {
      this.focus(session.activeApp);
    }
    return restored;
  }

  /**
   * Registers installed modules as apps. The load function goes through the
   * guarded loader, so a module never receives the kernel itself.
   */
  registerInstalledModules(): number {
    let count = 0;
    for (const installed of this.modules.list()) {
      if (!installed.enabled || this.apps.has(installed.manifest.id)) continue;
      this.registerApp({
        id: installed.manifest.id,
        name: installed.manifest.name,
        tagline: installed.manifest.tagline ?? "",
        glyph: "spark",
        keywords: [installed.manifest.id, "module", "installed"],
        load: () =>
          import("@/shell/module-loader").then((loader) => ({
            mount: loader.moduleApp(this, installed).mount,
          })),
      });
      count += 1;
    }
    return count;
  }

  registerApp(definition: AppDefinition): void {
    const index = this.apps.size + 1;
    this.apps.set(definition.id, definition);
    this.intents.register({
      id: `open:${definition.id}`,
      title: t("Open {name}", { name: definition.name }),
      titleAliases: [t("Apri {name}", { name: definition.name })],
      detail: definition.tagline,
      group: "Modules",
      keywords: [
        definition.id,
        ...(definition.keywords ?? []),
        "open",
        "launch",
        "go",
        "apri",
        "avvia",
      ],
      glyph: definition.glyph,
      shortcut: `Alt+${index}`,
      priority: 100 - index,
      run: () => {
        this.launch(definition.id);
      },
    });
  }

  listApps(): AppDefinition[] {
    return [...this.apps.values()];
  }

  getApp(appId: string): AppDefinition | undefined {
    return this.apps.get(appId);
  }

  launch(appId: string, params: Record<string, string> = {}): ProcessRecord | null {
    const app = this.apps.get(appId);
    if (!app) {
      this.notify(t("Unknown module: {id}", { id: appId }), "error");
      return null;
    }

    const existing = this.processes.get(appId);
    if (existing) {
      if (Object.keys(params).length > 0) this.processes.updateParams(appId, params);
      this.processes.focus(appId);
      return existing;
    }

    const record = this.processes.spawn(
      { id: app.id, name: app.name, glyph: app.glyph },
      params,
    );
    this.processes.focus(appId);
    return record;
  }

  focus(appId: string): boolean {
    return this.processes.focus(appId);
  }

  closeApp(appId = this.activeAppId): boolean {
    if (!appId) return false;
    const closed = this.processes.close(appId);
    if (closed) this.pipes.removeApp(appId);
    return closed;
  }

  setSettings(patch: Partial<Settings>): void {
    const previous = this.settingsState;
    const next = sanitizeSettings({ ...previous, ...patch });
    const changed = (Object.keys(next) as Array<keyof Settings>).some(
      (key) => next[key] !== previous[key],
    );
    if (!changed) return;
    this.settingsState = next;
    this.bus.emit("settings:change", { ...next });
    this.history.schedule(describeSettingsChange(previous, next), "settings");
  }

  /** Last value a live recipe produced, if any. */
  liveOutputOf(id: string): { preview: string; at: number; filtered: boolean } | undefined {
    return this.liveOutput.get(id);
  }

  /**
   * Records what a live recipe produced. Called by kernel/live.ts, which is
   * loaded after boot: the map and the event stay here so the dock needs no
   * knowledge of who filled them.
   */
  /**
   * Runs `fn` with a cause attached, so every write it makes is attributed.
   * Nested causes are restored, not lost.
   */
  withCause<T>(cause: Cause, fn: () => T): T {
    const previous = this.cause;
    this.cause = cause;
    try {
      return fn();
    } finally {
      this.cause = previous;
    }
  }

  /** The id of the last recorded write: what caused what is about to happen. */
  lastAuditId(): number | null {
    return this.audit.lastId();
  }

  /** The answer a lens shows right now. */
  lensResults(lens: Lens, limit = lens.limit): ReturnType<WorkspaceIndex["search"]> {
    return this.index.search(lens.query, limit);
  }

  /**
   * Applies a preset: content, lenses and quiet rules, in that order.
   *
   * Files first and rules last is deliberate. A preset that watched its own
   * directories would fire once per file it just wrote — every notification in
   * the workspace, before the person has read a single line of it.
   */
  applyPreset(preset: Preset): PresetApplyResult {
    const result = applyPresetContent(preset, {
      fs: this.fs,
      lenses: this.lenses,
      rules: this.rules,
    });
    if (result.created.length > 0) {
      this.index.rebuild();
      this.scheduleSave();
    }
    return result;
  }

  /** Called by the rule runner: the workspace-wide record of a decision. */
  recordRuleFired(rule: Rule, context: RuleContext): void {
    this.bus.emit("rule:fired", {
      id: rule.id,
      name: rule.name,
      at: context.at,
      path: context.path,
    });
  }

  recordLive(id: string, preview: string | null): void {
    const recipe = this.recipes.get(id);
    if (!recipe) return;
    const at = this.now();
    const filtered = preview === null;
    this.liveOutput.set(id, { preview: preview ?? "", at, filtered });
    this.bus.emit("recipe:live", {
      id,
      name: recipe.name,
      preview: preview ?? "",
      at,
      filtered,
    });
  }

  notify(message: string, tone: ToastTone = "info"): void {
    this.bus.emit("toast", { id: uid("toast"), message, tone });
  }

  /** JSON export for backup or inspection from Settings. */
  exportWorkspace(): string {
    return JSON.stringify(this.buildState(), null, 2);
  }

  /**
   * Replace the workspace from a JSON export. Validation happens on a probe
   * filesystem first, so a corrupt file never destroys the current state.
   */
  importWorkspace(json: string): WorkspaceImportResult {
    if (new TextEncoder().encode(json).length > MAX_IMPORT_BYTES) {
      return { ok: false, error: t("File is larger than the 5 MB import limit.") };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, error: t("Not valid JSON.") };
    }
    if (!isRecord(parsed) || parsed.version !== 1) {
      return { ok: false, error: t("Unsupported workspace version.") };
    }
    if (parsed.schema !== undefined) {
      const schema = parsed.schema;
      if (typeof schema !== "number" || !Number.isInteger(schema) || schema < 0) {
        return { ok: false, error: t("Malformed workspace schema.") };
      }
      if (schema > STATE_SCHEMA) {
        return { ok: false, error: t("Workspace was written by a newer AETHER version.") };
      }
    }
    if (!isRecord(parsed.vfs) || !isRecord(parsed.settings)) {
      return { ok: false, error: t("Workspace is missing its filesystem or settings.") };
    }

    // SAFETY: `isRecord` above proves the value is an object, and the probe
    // filesystem below is what actually validates its shape — a wrong shape
    // throws there, before anything is replaced.
    const vfs = parsed.vfs as unknown as VfsSnapshot;
    const settings = sanitizeSettings(parsed.settings);
    const session = sanitizeSession(parsed.session);

    const probe = new VirtualFileSystem(this.bus, { now: this.now });
    try {
      probe.hydrate(vfs);
    } catch {
      return { ok: false, error: t("Workspace filesystem is malformed.") };
    }

    this.processes.closeAll();
    this.fs.hydrate(vfs);
    this.pipes.reset();
    this.settingsState = settings;
    this.pendingSession = session;
    this.persistBlocked = null;
    this.persistNotices.clear();
    this.bus.emit("settings:change", { ...this.settingsState });
    this.history.reset(t("Workspace imported"));
    this.recipes.load();
    this.rules.load();
    this.capabilities.load();
    this.modules.load();
    this.lenses.load();
    this.index.rebuild();
    this.bus.emit("kernel:reset", {});

    const restored = this.restoreSession();
    if (restored === 0) this.launch("notes");
    this.scheduleSave();
    this.notify(
      t("Workspace imported — {nodes} nodes, {modules} modules restored.", {
        nodes: this.fs.nodeCount,
        modules: restored,
      }),
      "success",
    );
    return { ok: true, nodes: this.fs.nodeCount, modules: restored };
  }

  persistNow(): void {
    this.history.flush();
    if (!this.storage) return;
    if (this.saveTimer !== undefined) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    if (this.persistBlocked === "future") {
      this.reportPersistProblem(
        "schema",
        "This workspace was written by a newer AETHER. Saving is paused so it is not overwritten.",
      );
      return;
    }
    try {
      const json = JSON.stringify(this.buildState());
      this.storage.write(STATE_KEY, json);
      this.persistNotices.delete("quota");
      this.persistNotices.delete("unknown");
      this.bus.emit("persistence:save", {
        bytes: new TextEncoder().encode(json).length,
      });
    } catch (error) {
      const quota = isQuotaError(error);
      if (quota) logWarn("[aether] storage is full; workspace not saved", error);
      else logError("[aether] could not persist workspace", error);
      this.reportPersistProblem(
        quota ? "quota" : "unknown",
        quota
          ? "Storage is full — changes are not being saved. Export a backup, then free some space."
          : "Could not save the workspace to storage.",
      );
    }
  }

  private reportPersistProblem(reason: "quota" | "unknown" | "schema", message: string): void {
    this.bus.emit("persistence:error", { reason });
    if (this.persistNotices.has(reason)) return;
    this.persistNotices.add(reason);
    this.notify(message, "error");
  }

  resetWorkspace(): void {
    this.processes.closeAll();
    this.fs.reset();
    seedWorkspace(this.fs);
    this.pipes.reset();
    this.settingsState = { ...DEFAULT_SETTINGS };
    this.pendingSession = null;
    this.persistBlocked = null;
    this.persistNotices.clear();
    try {
      this.storage?.remove(STATE_KEY);
    } catch (error) {
      logWarn("[aether] could not clear persisted state", error);
    }
    this.bus.emit("settings:change", { ...this.settingsState });
    this.history.reset(t("Workspace reset"));
    this.recipes.load();
    this.rules.load();
    this.capabilities.load();
    this.modules.load();
    this.lenses.load();
    this.index.rebuild();
    this.bus.emit("kernel:reset", {});
    this.notify(t("Workspace reset. Seed content restored."), "success");
    this.launch("notes", { path: "/notes/Welcome.md" });
    this.scheduleSave();
  }

  private seedFresh(): void {
    this.fs.reset();
    seedWorkspace(this.fs);
  }

  private registerBuiltins(): void {
    if (this.builtinsRegistered) return;
    this.builtinsRegistered = true;

    this.intents.register({
      id: "workspace:new-note",
      title: t("New note"),
      detail: t("Create a markdown note and open it"),
      group: "Create",
      glyph: "notes",
      prefix: "new note",
      prefixAliases: ["nuova nota", "nuovo nota"],
      titleAliases: ["Nuova nota"],
      keywords: [
        "create",
        "write",
        "scratch",
        "markdown",
        "crea",
        "scrivi",
        "nota",
      ],
      priority: 80,
      run: (arg) => {
        this.launch("notes", arg ? { new: "1", title: arg } : { new: "1" });
      },
    });

    this.intents.register({
      id: "workspace:new-file",
      title: t("New file"),
      detail: t("Create a file in the explorer"),
      group: "Create",
      glyph: "files",
      prefix: "new file",
      prefixAliases: ["nuovo file"],
      titleAliases: ["Nuovo file"],
      keywords: ["create", "touch", "crea", "file"],
      priority: 60,
      run: () => {
        this.launch("files", { create: "file" });
      },
    });

    this.intents.register({
      id: "workspace:find",
      title: t("Find in workspace"),
      detail: t("Search every path in the virtual file system"),
      group: "Files",
      glyph: "search",
      prefix: "find",
      prefixAliases: ["trova", "cerca"],
      keywords: ["search", "locate", "filter", "cerca", "trova"],
      priority: 55,
      run: (arg) => {
        this.launch("files", arg ? { query: arg } : { focusSearch: "1" });
      },
    });

    this.intents.register({
      id: "workspace:run",
      title: t("Run shell command"),
      detail: t("Execute a command in the terminal"),
      group: "System",
      glyph: "terminal",
      prefix: "run",
      prefixAliases: ["esegui"],
      keywords: ["terminal", "exec", "shell", "command", "comando"],
      priority: 50,
      run: (arg) => {
        this.launch("terminal", arg ? { command: arg } : {});
      },
    });

    this.intents.register({
      id: "appearance:theme",
      title: t("Switch theme"),
      detail: t("theme dark · theme light · theme system"),
      group: "Appearance",
      glyph: "sun",
      prefix: "theme",
      prefixAliases: ["tema", "colore"],
      keywords: [
        "dark",
        "light",
        "system",
        "appearance",
        "colour",
        "scuro",
        "chiaro",
        "sistema",
      ],
      priority: 40,
      run: (arg) => {
        const value = THEME_ALIASES[arg.trim().toLowerCase()];
        if (value) {
          this.setSettings({ theme: value });
          this.notify(t("Theme set to {theme}.", { theme: t(value) }), "success");
        } else if (!value) {
          this.toggleTheme();
        } else {
          this.notify(t("Use “theme dark”, “theme light” or “theme system”."), "warn");
        }
      },
    });

    this.intents.register({
      id: "appearance:mode",
      title: t("Switch intent mode"),
      detail: t("mode deep · mode command · mode canvas"),
      group: "Workspace",
      glyph: "mode",
      prefix: "mode",
      prefixAliases: ["modalità", "modo"],
      keywords: [
        "deep",
        "work",
        "command",
        "lab",
        "canvas",
        "density",
        "posture",
        "profondo",
        "comando",
        "tavolo",
      ],
      priority: 45,
      run: (arg) => {
        const value = MODE_ALIASES[arg.trim().toLowerCase()];
        if (value) {
          this.setSettings({ mode: value });
          this.notify(t("Mode set to {mode}.", { mode: value }), "success");
        } else if (!value) {
          const index = WORKSPACE_MODES.indexOf(this.settingsState.mode);
          const next = WORKSPACE_MODES[(index + 1) % WORKSPACE_MODES.length] ?? "deep";
          this.setSettings({ mode: next });
          this.notify(t("Mode set to {mode}.", { mode: next }), "success");
        } else {
          this.notify(t("Use “mode deep”, “mode command” or “mode canvas”."), "warn");
        }
      },
    });

    this.intents.register({
      id: "appearance:toggle-theme",
      title: t("Toggle light / dark"),
      group: "Appearance",
      glyph: "moon",
      keywords: ["theme", "appearance", "night"],
      priority: 35,
      run: () => this.toggleTheme(),
    });

    this.intents.register({
      id: "appearance:motion",
      title: t("Toggle reduced motion"),
      group: "Appearance",
      glyph: "bolt",
      keywords: ["animation", "accessibility", "motion", "reduce"],
      priority: 20,
      run: () => {
        const reduceMotion = !this.settingsState.reduceMotion;
        this.setSettings({ reduceMotion });
        this.notify(reduceMotion ? t("Motion reduced.") : t("Motion restored."), "success");
      },
    });

    this.intents.register({
      id: "process:close",
      title: t("Close current module"),
      group: "Processes",
      glyph: "close",
      keywords: ["quit", "exit", "dismiss"],
      shortcut: "Mod+W",
      priority: 30,
      run: () => {
        const closed = this.closeApp();
        if (!closed) this.notify(t("No module is open."), "warn");
      },
    });

    this.intents.register({
      id: "system:reset",
      title: t("Reset workspace…"),
      detail: t("Restore seed content — opens Settings"),
      group: "System",
      glyph: "settings",
      keywords: ["clear", "erase", "factory", "delete"],
      priority: 10,
      run: () => {
        this.launch("settings", { section: "reset" });
      },
    });

    this.intents.register({
      id: "system:about",
      title: t("About AETHER"),
      detail: t("Version {version} · zero runtime dependencies", { version: AETHER_VERSION }),
      group: "System",
      glyph: "spark",
      keywords: ["version", "info", "help"],
      priority: 5,
      run: () => {
        this.notify(
          t("AETHER OS {version} — {modules} modules live, {nodes} fs nodes.", {
            version: AETHER_VERSION,
            modules: this.processes.list().length,
            nodes: this.fs.nodeCount,
          }),
          "info",
        );
      },
    });

    this.intents.registerProvider({
      id: "query",
      search: (query) => {
        if (!/\s*[a-z]+:|#\S/.test(query) || query.trim().length < 3) return [];
        return this.index.search(query, 6).map((hit) => ({
          score: 90 + Math.min(40, hit.score),
          indices: [],
          command: {
            id: `query:${hit.path}`,
            title: hit.path,
            detail: hit.snippet,
            group: "Files" as const,
            glyph: "search" as const,
            run: () => {
              if (/\.(md|markdown|txt)$/i.test(hit.path)) this.launch("notes", { path: hit.path });
              else this.launch("files", { path: hit.path });
            },
          },
        }));
      },
    });

    this.intents.registerProvider({
      id: "files",
      search: (query) => {
        if (query.trim().length < 2) return [];
        return this.fs.search(query, 6).map(({ path, node, score }) => ({
          score: score + 30,
          indices: [],
          command: {
            id: `file:${path}`,
            title: path,
            detail:
              node.kind === "dir"
                ? "Directory"
                : `${mediaOf(node.name)} · ${formatRelative(node.updatedAt)}`,
            group: "Files" as const,
            glyph: node.kind === "dir" ? "folder" : "file",
            run: () => {
              if (node.kind === "dir") {
                this.launch("files", { path });
              } else if (mediaOf(node.name) === "json") {
                this.launch("files", { path });
              } else {
                this.launch("notes", { path });
              }
            },
          },
        }));
      },
    });
  }

  private toggleTheme(): void {
    const current = this.settingsState.theme;
    const next = current === "light" ? "dark" : "light";
    this.setSettings({ theme: next });
    this.notify(t("Theme set to {theme}.", { theme: t(next) }), "success");
  }

  private readState(): PersistedState | null {
    if (!this.storage) return null;
    try {
      const result = parsePersisted(this.storage.read(STATE_KEY));
      if (!result.ok) {
        if (result.reason === "future") {
          this.persistBlocked = "future";
          logWarn("[aether] persisted state uses a newer schema; saving is paused to protect it");
        } else if (result.reason !== "json") {
          logWarn(`[aether] persisted state rejected (${result.reason})`);
        }
        return null;
      }
      if (result.migratedFrom !== null) {
        console.info(`[aether] migrated persisted state from schema ${result.migratedFrom}`);
      }
      return result.state;
    } catch (error) {
      logWarn("[aether] could not read persisted state", error);
      return null;
    }
  }

  private buildState(): PersistedState {
    const open = [...this.processes.list()].sort((a, b) => a.startedAt - b.startedAt);
    return serializePersisted({
      settings: { ...this.settingsState },
      vfs: this.fs.serialize(),
      session: {
        openApps: open.map((process) => process.appId),
        activeApp: this.activeAppId,
      },
    });
  }

  private scheduleSave(): void {
    if (!this.storage || !this.booted) return;
    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.persistNow();
    }, SAVE_DEBOUNCE_MS);
  }
}

function sanitizeSettings(input: unknown): Settings {
  const raw = isRecord(input) ? input : {};
  const theme =
    raw.theme === "dark" || raw.theme === "light" || raw.theme === "system"
      ? raw.theme
      : DEFAULT_SETTINGS.theme;
  const accent =
    raw.accent === "signal" ||
    raw.accent === "cobalt" ||
    raw.accent === "moss" ||
    raw.accent === "amber"
      ? raw.accent
      : DEFAULT_SETTINGS.accent;
  const density =
    raw.density === "compact" || raw.density === "comfortable"
      ? raw.density
      : DEFAULT_SETTINGS.density;
  const mode =
    raw.mode === "deep" || raw.mode === "command" || raw.mode === "canvas"
      ? raw.mode
      : DEFAULT_SETTINGS.mode;
  return {
    theme,
    accent,
    density,
    reduceMotion: raw.reduceMotion === true,
    mode,
  };
}

function describeSettingsChange(previous: Settings, next: Settings): string {
  if (previous.mode !== next.mode) return t("Mode → {mode}", { mode: next.mode.toUpperCase() });
  if (previous.theme !== next.theme) return t("Theme → {theme}", { theme: next.theme });
  if (previous.accent !== next.accent) return t("Accent → {accent}", { accent: next.accent });
  if (previous.density !== next.density) return t("Density → {density}", { density: next.density });
  if (previous.reduceMotion !== next.reduceMotion) {
    return next.reduceMotion ? t("Motion reduced") : t("Motion restored");
  }
  return t("Appearance updated");
}

function describeFsChange(
  change: FsChange,
): { label: string; kind: "create" | "update" | "delete" | "move" } | null {
  switch (change.type) {
    case "create":
      return { label: t("Created {path}", { path: change.path }), kind: "create" };
    case "update":
      return { label: t("Edited {path}", { path: change.path }), kind: "update" };
    case "delete":
      return { label: t("Deleted {path}", { path: change.path }), kind: "delete" };
    case "move":
      return {
        label: t("Moved {from} → {to}", { from: change.from ?? "?", to: change.path }),
        kind: "move",
      };
    default:
      return null;
  }
}

function sanitizeSession(input: unknown): PersistedSession {
  const raw = isRecord(input) ? input : {};
  const openApps = Array.isArray(raw.openApps)
    ? raw.openApps.filter((item): item is string => typeof item === "string")
    : [];
  const activeApp = typeof raw.activeApp === "string" ? raw.activeApp : null;
  return { openApps, activeApp };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isQuotaError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return (
      error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      error.code === 22 ||
      error.code === 1014
    );
  }
  if (isRecord(error)) {
    return (
      error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED"
    );
  }
  return false;
}

/** Exposed for the shell: typed access to a filesystem change. */
export type { FsChange };
