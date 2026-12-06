import type { AppContext, AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import type { ProcessRecord, Settings, Widget } from "@/shared/types";
import { WORKSPACE_MODES } from "@/shared/types";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { ShortcutManager } from "@/kernel/shortcuts";
import { applyThemePack, getSavedThemePack } from "@/design/theme";
import {
  formatBytes,
  formatClock,
  formatDay,
  formatDuration,
  modLabel,
} from "@/shared/util";
import { CommandBar } from "./command-bar";
import { openHelp } from "./help-dialog";
import { ToastStack } from "./toasts";
import { Halo } from "./halo";
import { openPipeboard } from "./pipeboard";
import { openTimeline } from "./timeline";
import "./shell.css";
import { t } from "@/shared/i18n";

interface Layer {
  appId: string;
  def: AppDefinition;
  index: number;
  section: HTMLElement;
  body: HTMLElement;
  titleEl: HTMLElement;
  kickerEl: HTMLElement;
  taglineEl: HTMLElement;
  aborter: AbortController;
  params: Record<string, string>;
  paramListeners: Set<(params: Record<string, string>) => void>;
  disposers: Array<() => void>;
  cleanup?: () => void;
  ready: boolean;
}

/**
 * Presentation layer. It mirrors kernel events into DOM layers and owns no
 * domain state of its own beyond ephemeral view bookkeeping.
 */
export class Shell {
  private readonly kernel: Kernel;
  private readonly commandBar: CommandBar;
  private readonly toasts: ToastStack;
  private readonly halo: Halo;
  private readonly shortcuts = new ShortcutManager();
  private readonly media = window.matchMedia("(prefers-color-scheme: dark)");
  private root!: HTMLElement;
  private readonly layers = new Map<string, Layer>();
  private readonly widgets = new Map<string, Widget[]>();
  private readonly railButtons = new Map<string, HTMLButtonElement>();
  private readonly offs: Array<() => void> = [];
  private readonly timers: Array<ReturnType<typeof setInterval>> = [];

  private stageEl!: HTMLElement;
  private layersEl!: HTMLElement;
  private emptyEl!: HTMLElement;
  private widgetsEl!: HTMLElement;
  private inspectorApp!: HTMLElement;
  private inspectorHint!: HTMLElement;
  private traceIndex!: HTMLElement;
  private traceApp!: HTMLElement;
  private traceDetail!: HTMLElement;
  private themeBtn!: HTMLButtonElement;
  private modeBtn!: HTMLButtonElement;
  private modeLabelEl!: HTMLElement;
  private lastMode: Settings["mode"] | null = null;
  private pipesBtn!: HTMLButtonElement;
  private pipesCount!: HTMLElement;
  private historyBtn!: HTMLButtonElement;
  private historyCount!: HTMLElement;
  private clockTime!: HTMLElement;
  private clockDay!: HTMLElement;
  private railFoot!: HTMLElement;
  private statModules!: HTMLElement;
  private statNodes!: HTMLElement;
  private statEvents!: HTMLElement;
  private statUptime!: HTMLElement;
  private activeAppId: string | null = null;

  constructor(kernel: Kernel, mount: HTMLElement) {
    this.kernel = kernel;
    this.commandBar = new CommandBar(kernel);
    this.toasts = new ToastStack(kernel);
    this.halo = new Halo(kernel);
    this.build(mount);
    this.bindKernel();
    this.bindShortcuts();
    this.registerIntents();
    this.applySettings(kernel.settings);
    this.startClock();
    this.startSessionStats();
    this.syncRail();
    this.renderEmpty();
    this.renderInspector();
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const timer of this.timers) clearInterval(timer);
    this.commandBar.dispose();
    this.toasts.dispose();
    this.halo.dispose();
    this.root.remove();
  }

  /* ——— DOM construction ————————————————————————————————— */

  private build(mount: HTMLElement): void {
    const apps = this.kernel.listApps();

    const brand = el("div", { className: "brand" }, [
      el("span", { className: "brand-mark", text: t("AETHER") }),
      el("span", { className: "brand-slash", text: "/" }),
      el("span", { className: "brand-os", text: t("OS") }),
      el("span", { className: "brand-ver mono", text: "0.1" }),
    ]);

    this.traceIndex = el("span", { className: "trace-index mono", text: "00" });
    this.traceApp = el("span", { className: "trace-app", text: t("NO MODULE") });
    this.traceDetail = el("span", { className: "trace-detail truncate", text: t("Press the intent bar") });
    const trace = el(
      "div",
      { className: "masthead-trace", attrs: { "aria-live": "polite" } },
      [
        this.traceIndex,
        el("span", { className: "trace-sep", text: "/" }),
        this.traceApp,
        this.traceDetail,
      ],
    );

    this.themeBtn = el("button", {
      className: "icon-btn theme-btn",
      attrs: { type: "button", "aria-label": t("Toggle theme") },
    });
    this.themeBtn.addEventListener("click", () => this.toggleTheme());

    this.clockTime = el("span", { className: "clock-time mono" });
    this.clockDay = el("span", { className: "clock-day micro" });

    this.modeLabelEl = el("span", { className: "mode-label", text: t("DEEP WORK") });
    this.modeBtn = el("button", {
      className: "mode-chip",
      attrs: {
        type: "button",
        title: t("Switch intent mode (Alt+M)"),
        "aria-label": t("Switch intent mode"),
      },
      dataset: { mode: this.kernel.settings.mode },
    }, [el("span", { className: "mode-led", attrs: { "aria-hidden": "true" } }), this.modeLabelEl]);
    this.modeBtn.addEventListener("click", () => this.cycleMode());

    this.pipesCount = el("span", { className: "tool-count mono", text: "0" });
    this.pipesBtn = el("button", {
      className: "tool-chip",
      attrs: {
        type: "button",
        title: t("Live module pipes (Alt+P)"),
        "aria-label": t("Open pipeboard"),
      },
      dataset: { tool: "pipes" },
    }, [
      el("span", { className: "tool-glyph", html: icon("link", 13) }),
      el("span", { className: "tool-label", text: t("Pipes") }),
      this.pipesCount,
    ]);
    this.pipesBtn.addEventListener("click", () => openPipeboard(this.kernel));

    this.historyCount = el("span", { className: "tool-count mono", text: "1" });
    this.historyBtn = el("button", {
      className: "tool-chip",
      attrs: {
        type: "button",
        title: t("Workspace time travel (Alt+T)"),
        "aria-label": t("Open workspace timeline"),
      },
      dataset: { tool: "history" },
    }, [
      el("span", { className: "tool-glyph", html: icon("clock", 13) }),
      el("span", { className: "tool-label", text: t("Time") }),
      this.historyCount,
    ]);
    this.historyBtn.addEventListener("click", () => openTimeline(this.kernel));

    const header = el("header", { className: "masthead" }, [
      brand,
      trace,
      el("div", { className: "masthead-tools" }, [
        this.modeBtn,
        this.pipesBtn,
        this.historyBtn,
        this.themeBtn,
        el("div", { className: "clock" }, [this.clockTime, this.clockDay]),
        el("span", {
          className: "kernel-led",
          attrs: { role: "img", title: t("Local kernel online"), "aria-label": t("Kernel online") },
        }),
      ]),
    ]);

    const railList = el("div", {
      className: "rail-list",
      attrs: { role: "navigation", "aria-label": t("Modules") },
    });
    apps.forEach((app, index) => {
      const number = String(index + 1).padStart(2, "0");
      const button = el(
        "button",
        {
          className: "rail-item",
          attrs: {
            type: "button",
            title: `${app.name} · Alt+${index + 1}`,
            "aria-label": t("Open {name}", { name: app.name }),
          },
          dataset: { app: app.id },
        },
        [
          el("span", { className: "rail-index mono", text: number }),
          el("span", { className: "rail-glyph", html: icon(app.glyph, 19) }),
          el("span", { className: "rail-name", text: app.name }),
          el("span", { className: "rail-dot", attrs: { "aria-hidden": "true" } }),
        ],
      );
      button.addEventListener("click", () => this.kernel.launch(app.id));
      this.railButtons.set(app.id, button);
      railList.append(button);
    });

    this.railFoot = el("span", { className: "rail-foot mono", text: `00/${String(apps.length).padStart(2, "0")}` });

    const rail = el("nav", { className: "rail", attrs: { "aria-label": t("Modules") } }, [
      el("span", { className: "rail-label micro", text: t("Mod") }),
      railList,
      el("div", { className: "rail-base" }, [
        el("span", { className: "rail-led", attrs: { "aria-hidden": "true" } }),
        this.railFoot,
      ]),
    ]);

    this.emptyEl = this.buildEmptyStage();
    this.layersEl = el("div", { className: "stage-layers" });
    this.stageEl = el(
      "section",
      {
        className: "stage",
        attrs: { "aria-label": t("Workspace stage"), tabindex: "-1", id: "aether-stage" },
      },
      [this.emptyEl, this.layersEl],
    );

    this.widgetsEl = el("div", { className: "inspector-widgets" });
    this.inspectorApp = el("span", { className: "inspector-app mono", text: "—" });
    this.inspectorHint = el("p", {
      className: "inspector-empty",
      text: t("Focus a module to see its contextual signals."),
    });
    this.statModules = el("dd", { className: "mono" });
    this.statNodes = el("dd", { className: "mono" });
    this.statEvents = el("dd", { className: "mono" });
    this.statUptime = el("dd", { className: "mono" });

    const sessionDl = el("dl", { className: "session-stats" }, [
      this.sessionRow(t("Modules"), this.statModules),
      this.sessionRow(t("VFS nodes"), this.statNodes),
      this.sessionRow(t("Bus events"), this.statEvents),
      this.sessionRow(t("Uptime"), this.statUptime),
    ]);

    const inspector = el(
      "aside",
      { className: "inspector", attrs: { "aria-label": t("Context and session") } },
      [
        el("div", { className: "inspector-head" }, [
          el("span", { className: "micro", text: t("Context") }),
          this.inspectorApp,
        ]),
        this.widgetsEl,
        el("div", { className: "inspector-rule" }),
        el("div", { className: "inspector-head" }, [el("span", { className: "micro", text: t("Session") })]),
        sessionDl,
        el("div", { className: "inspector-foot" }, [
          el("span", { className: "mono", text: `${modLabel()}K` }),
          el("span", { text: t("intent") }),
          el("span", { className: "inspector-foot-sep", text: "·" }),
          el("span", { className: "mono", text: "?" }),
          el("span", { text: t("keys") }),
        ]),
      ],
    );

    this.root = el("div", { className: "aether" }, [
      header,
      el("main", { className: "workspace" }, [rail, this.stageEl, inspector]),
      this.commandBar.element,
      this.toasts.element,
    ]);
    mount.append(this.root);
    this.renderInspector();
  }

  private sessionRow(label: string, value: HTMLElement): HTMLElement {
    return el("div", { className: "session-row" }, [
      el("dt", { className: "session-label", text: label }),
      value,
    ]);
  }

  private buildEmptyStage(): HTMLElement {
    const open = (appId: string) =>
      el("button", {
        className: "btn",
        html: `${icon(appId === "notes" ? "notes" : appId === "files" ? "files" : "terminal", 14)}<span>${appId[0]?.toUpperCase()}${appId.slice(1)}</span>`,
        attrs: { type: "button" },
      });

    const notes = open("notes");
    notes.dataset.variant = "accent";
    notes.addEventListener("click", () => this.kernel.launch("notes"));
    const files = open("files");
    files.addEventListener("click", () => this.kernel.launch("files"));
    const terminal = open("terminal");
    terminal.addEventListener("click", () => this.kernel.launch("terminal"));

    return el("div", { className: "stage-empty" }, [
      el("span", { className: "stage-kicker micro", text: t("AETHER / Stage") }),
      el("h2", { className: "stage-headline" }, [
        t("One surface."),
        el("br"),
        el("span", { text: t("Zero clutter.") }),
      ]),
      el("p", {
        className: "stage-sub",
        text: t("Modules arrive when intent arrives. The workspace keeps one focal surface, a context rail and a single line of command."),
      }),
      el("div", { className: "stage-actions" }, [notes, files, terminal]),
      el("div", { className: "stage-keys" }, [
        el("kbd", { className: "kbd", text: `${modLabel()}K` }),
        el("span", { text: t("summon intent") }),
        el("span", { className: "stage-key-sep", text: "·" }),
        el("kbd", { className: "kbd", text: t("Alt 1–6") }),
        el("span", { text: t("modules") }),
        el("span", { className: "stage-key-sep", text: "·" }),
        el("kbd", { className: "kbd", text: "?" }),
        el("span", { text: t("keymap") }),
      ]),
    ]);
  }

  /* ——— Kernel wiring ————————————————————————————————————— */

  private bindKernel(): void {
    const { bus } = this.kernel;
    this.offs.push(
      bus.on("kernel:ready", () => {
        this.applySettings(this.kernel.settings);
        this.syncRail();
        this.updateSessionStats();
      }),
      bus.on("kernel:reset", () => {
        this.applySettings(this.kernel.settings);
        this.updateSessionStats();
      }),
      bus.on("process:spawn", ({ process }) => {
        this.mountLayer(process);
        this.syncRail();
        this.updateSessionStats();
      }),
      bus.on("process:focus", ({ appId }) => {
        this.activeAppId = appId;
        this.syncLayerStates();
        this.syncRail();
        this.updateTrace();
        this.renderInspector();
        this.renderEmpty();
      }),
      bus.on("process:state", () => {
        this.syncLayerStates();
        this.syncRail();
      }),
      bus.on("process:params", ({ appId, params }) => {
        const layer = this.layers.get(appId);
        if (!layer) return;
        Object.assign(layer.params, params);
        for (const listener of layer.paramListeners) {
          try {
            listener({ ...layer.params });
          } catch (error) {
            console.error("[aether] params listener failed", error);
          }
        }
      }),
      bus.on("process:close", ({ appId }) => {
        this.removeLayer(appId);
        this.syncRail();
        this.updateSessionStats();
      }),
      bus.on("settings:change", (settings) => {
        this.applySettings(settings);
      }),
      bus.on("pipe:change", (state) => {
        this.updateToolCounts(state.links.length);
      }),
      bus.on("history:change", ({ entries }) => {
        this.updateToolCounts(undefined, entries.length);
      }),
    );

    const onScheme = (): void => {
      if (this.kernel.settings.theme === "system") this.applySettings(this.kernel.settings);
    };
    this.media.addEventListener("change", onScheme);
    this.offs.push(() => this.media.removeEventListener("change", onScheme));
  }

  private updateToolCounts(pipeLinks?: number, historyEntries?: number): void {
    if (pipeLinks !== undefined) setText(this.pipesCount, String(pipeLinks));
    if (historyEntries !== undefined) setText(this.historyCount, String(historyEntries));
  }

  private mountLayer(process: ProcessRecord): void {
    if (this.layers.has(process.appId)) return;
    const def = this.kernel.getApp(process.appId);
    if (!def) return;
    const index = this.kernel.listApps().findIndex((app) => app.id === def.id) + 1;
    const aborter = new AbortController();

    const titleEl = el("h1", { className: "layer-title", text: def.name });
    const kickerEl = el("span", {
      className: "layer-kicker micro",
      text: `Module ${String(index).padStart(2, "0")} / ${def.name}`,
    });
    const taglineEl = el("span", { className: "layer-tagline", text: def.tagline });
    const body = el("div", { className: "layer-body" });
    const closeBtn = el("button", {
      className: "icon-btn layer-close",
      html: icon("close", 15),
      attrs: {
        type: "button",
        "aria-label": t("Close {name}", { name: def.name }),
        title: t("Close {name} ({mod}W)", { name: def.name, mod: modLabel() }),
      },
    });
    closeBtn.addEventListener("click", () => this.kernel.closeApp(def.id));

    const section = el(
      "section",
      {
        className: "stage-layer",
        dataset: { app: def.id, state: "background" },
        attrs: { "aria-label": t("{name} module", { name: def.name }), "aria-hidden": "true" },
      },
      [
        el("header", { className: "layer-head" }, [
          el("span", { className: "layer-index mono", text: String(index).padStart(2, "0") }),
          el("div", { className: "layer-heading" }, [kickerEl, titleEl, taglineEl]),
          el("div", { className: "layer-actions" }, [closeBtn]),
        ]),
        body,
      ],
    );

    body.append(
      el("div", { className: "layer-boot" }, [
        el("span", { className: "boot-bar", attrs: { "aria-hidden": "true" } }),
        el("span", { className: "micro", text: t("Loading {name} module…", { name: def.name }) }),
      ]),
    );

    const layer: Layer = {
      appId: def.id,
      def,
      index,
      section,
      body,
      titleEl,
      kickerEl,
      taglineEl,
      aborter,
      params: { ...process.params },
      paramListeners: new Set(),
      disposers: [],
      ready: false,
    };
    this.layers.set(def.id, layer);
    this.layersEl.append(section);
    this.syncLayerStates();
    void this.loadLayer(layer);
  }

  private async loadLayer(layer: Layer): Promise<void> {
    try {
      const module = await layer.def.load();
      if (layer.aborter.signal.aborted || !this.kernel.processes.get(layer.appId)) return;
      clear(layer.body);
      const ctx = this.createContext(layer);
      const cleanup = module.mount(ctx);
      if (typeof cleanup === "function") layer.cleanup = cleanup;
      layer.ready = true;
      layer.body.dataset.ready = "true";
    } catch (error) {
      if (layer.aborter.signal.aborted) return;
      console.error(`[aether] module ${layer.appId} failed`, error);
      clear(layer.body);
      layer.body.append(this.buildLoadError(layer, error));
      this.kernel.notify(t("{name} failed to load.", { name: layer.def.name }), "error");
    }
  }

  private buildLoadError(layer: Layer, error: unknown): HTMLElement {
    const retry = el("button", {
      className: "btn",
      text: t("Retry module"),
      attrs: { type: "button" },
    });
    retry.addEventListener("click", () => {
      const params = { ...layer.params };
      this.kernel.closeApp(layer.appId);
      this.kernel.launch(layer.appId, params);
    });
    return el("div", { className: "layer-error" }, [
      el("span", { className: "layer-error-glyph", html: icon("alert", 22) }),
      el("h2", { text: t("{name} could not start", { name: layer.def.name }) }),
      el("p", {
        className: "mono",
        text: error instanceof Error ? error.message : String(error),
      }),
      retry,
    ]);
  }

  private createContext(layer: Layer): AppContext {
    const kernel = this.kernel;
    return {
      kernel,
      appId: layer.appId,
      root: layer.body,
      params: layer.params,
      signal: layer.aborter.signal,
      pipes: {
        output: (definition) =>
          kernel.pipes.declareOutput(
            { id: layer.appId, name: layer.def.name },
            definition,
          ),
        input: (definition, handler) =>
          kernel.pipes.declareInput(
            { id: layer.appId, name: layer.def.name },
            definition,
            handler,
          ),
      },
      halo: {
        show: (request) => this.halo.show({ ...request, source: layer.appId }),
        hide: () => this.halo.hide(),
      },
      commands: {
        register: (command) => {
          const off = kernel.intents.register({
            ...command,
            id: `module:${layer.appId}:${command.id}`,
            group: command.group ?? "Extensions",
            priority: command.priority ?? 30,
          });
          layer.disposers.push(off);
          return off;
        },
      },
      setTitle: (title) => {
        const value = title.trim() || layer.def.name;
        layer.titleEl.textContent = value;
        if (this.activeAppId === layer.appId) {
          this.updateTrace();
          document.title = `${value} — AETHER`;
        }
      },
      setWidgets: (widgets) => {
        this.widgets.set(layer.appId, [...widgets]);
        if (this.activeAppId === layer.appId) this.renderInspector();
      },
      notify: (message, tone = "info") => kernel.notify(message, tone),
      onParams: (listener) => {
        layer.paramListeners.add(listener);
        return () => layer.paramListeners.delete(listener);
      },
      isActive: () => this.activeAppId === layer.appId,
      onVisibility: (listener) => {
        listener(this.activeAppId === layer.appId);
        return kernel.bus.on("process:state", (event) => {
          if (event.appId === layer.appId) listener(event.state === "active");
        });
      },
    };
  }

  private removeLayer(appId: string): void {
    const layer = this.layers.get(appId);
    if (!layer) return;
    this.kernel.pipes.removeApp(appId);
    this.halo.hide();
    layer.aborter.abort();
    for (const dispose of layer.disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        console.error(`[aether] command disposer for ${appId} failed`, error);
      }
    }
    if (layer.cleanup) {
      try {
        layer.cleanup();
      } catch (error) {
        console.error(`[aether] cleanup for ${appId} failed`, error);
      }
    }
    layer.section.remove();
    this.layers.delete(appId);
    this.widgets.delete(appId);
  }

  private syncLayerStates(): void {
    for (const [appId, layer] of this.layers) {
      const active = appId === this.activeAppId;
      layer.section.dataset.state = active ? "active" : "background";
      layer.section.inert = !active;
      layer.section.setAttribute("aria-hidden", String(!active));
    }
  }

  private syncRail(): void {
    const processes = this.kernel.processes.list();
    for (const [appId, button] of this.railButtons) {
      const active = appId === this.activeAppId;
      const open = Boolean(this.kernel.processes.get(appId));
      button.dataset.active = String(active);
      button.dataset.open = String(open);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    setText(
      this.railFoot,
      `${String(processes.length).padStart(2, "0")}/${String(this.railButtons.size).padStart(2, "0")}`,
    );
  }

  private updateTrace(): void {
    const layer = this.activeAppId ? this.layers.get(this.activeAppId) : undefined;
    if (!layer) {
      setText(this.traceIndex, "00");
      setText(this.traceApp, "NO MODULE");
      setText(this.traceDetail, "Press the intent bar");
      document.title = "AETHER";
      return;
    }
    setText(this.traceIndex, String(layer.index).padStart(2, "0"));
    setText(this.traceApp, layer.def.name.toUpperCase());
    setText(this.traceDetail, layer.titleEl.textContent ?? layer.def.name);
    document.title = `${layer.titleEl.textContent ?? layer.def.name} — AETHER`;
  }

  private renderEmpty(): void {
    this.emptyEl.hidden = this.activeAppId !== null;
  }

  private renderInspector(): void {
    const layer = this.activeAppId ? this.layers.get(this.activeAppId) : undefined;
    setText(this.inspectorApp, layer ? layer.def.name.toUpperCase() : "—");
    clear(this.widgetsEl);
    if (!layer) {
      this.widgetsEl.append(this.inspectorHint);
      return;
    }
    const widgets = this.widgets.get(layer.appId) ?? [];
    if (widgets.length === 0) {
      this.widgetsEl.append(
        el("p", {
          className: "inspector-empty",
          text: t("No contextual signals yet. Interact with the module."),
        }),
      );
      return;
    }
    for (const widget of widgets) {
      const card = el("div", { className: "widget", dataset: { tone: widget.tone ?? "default" } }, [
        el("span", { className: "widget-label micro", text: widget.label }),
        el("span", { className: "widget-value mono", text: widget.value }),
      ]);
      if (widget.hint) {
        card.append(el("span", { className: "widget-hint truncate", text: widget.hint }));
      }
      this.widgetsEl.append(card);
    }
  }

  /* ——— Clock, session, appearance ——————————————————————— */

  private startClock(): void {
    const update = (): void => {
      const now = new Date();
      setText(this.clockTime, formatClock(now));
      setText(this.clockDay, formatDay(now));
    };
    update();
    this.timers.push(setInterval(update, 15_000));
  }

  private startSessionStats(): void {
    this.updateSessionStats();
    this.timers.push(setInterval(() => this.updateSessionStats(), 1000));
  }

  private updateSessionStats(): void {
    const processes = this.kernel.processes.list();
    setText(this.statModules, String(processes.length));
    setText(this.statNodes, String(this.kernel.fs.nodeCount));
    setText(this.statEvents, String(this.kernel.bus.emissions));
    setText(this.statUptime, formatDuration(this.kernel.uptimeMs));
    this.commandBar.setStats(
      t("{mods} MOD · {nodes} NODES · {size}", {
        mods: String(processes.length).padStart(2, "0"),
        nodes: this.kernel.fs.nodeCount,
        size: formatBytes(this.kernel.fs.byteSize),
      }),
    );
  }

  private resolvedTheme(): "dark" | "light" {
    const mode = this.kernel.settings.theme;
    if (mode === "dark" || mode === "light") return mode;
    return this.media.matches ? "dark" : "light";
  }

  private applySettings(settings: Settings): void {
    const resolved = this.resolvedTheme();
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.accent = settings.accent;
    root.dataset.density = settings.density;
    root.dataset.motion = settings.reduceMotion ? "reduced" : "full";
    root.dataset.mode = settings.mode;
    applyThemePack(getSavedThemePack(), resolved);
    if (this.lastMode !== null && this.lastMode !== settings.mode) {
      root.dataset.modeShift = "true";
      window.setTimeout(() => {
        delete root.dataset.modeShift;
      }, 260);
    }
    this.lastMode = settings.mode;
    this.modeBtn.dataset.mode = settings.mode;
    setText(this.modeLabelEl, MODE_LABELS[settings.mode]);
    this.modeBtn.setAttribute(
      "aria-label",
      t("Intent mode: {mode}. Switch mode.", { mode: MODE_LABELS[settings.mode] }),
    );
    this.modeBtn.title = t("Switch mode (Alt+M) — {mode}", { mode: MODE_LABELS[settings.mode] });
    this.updateToolCounts(this.kernel.pipes.getState().links.length, this.kernel.history.timeline().entries.length);
    const background =
      getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() ||
      (resolved === "dark" ? "#0a0a0b" : "#f2efe7");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", background);

    const action = resolved === "dark" ? "light" : "dark";
    this.themeBtn.innerHTML = icon(resolved === "dark" ? "sun" : "moon", 16);
    const actionLabel = t("Switch to {theme} theme", { theme: t(action) });
    this.themeBtn.title = actionLabel;
    this.themeBtn.setAttribute("aria-label", actionLabel);
    this.themeBtn.setAttribute("aria-pressed", String(resolved === "dark"));
  }

  private toggleTheme(): void {
    const next = this.resolvedTheme() === "dark" ? "light" : "dark";
    this.kernel.setSettings({ theme: next });
    this.kernel.notify(t("Theme: {theme}", { theme: t(next) }), "success");
  }

  private cycleMode(direction: 1 | -1 = 1): void {
    const order = WORKSPACE_MODES;
    const current = order.indexOf(this.kernel.settings.mode);
    const next = order[(current + direction + order.length) % order.length] ?? "deep";
    this.setMode(next);
  }

  private setMode(mode: Settings["mode"]): void {
    if (this.kernel.settings.mode === mode) {
      this.kernel.notify(t("Already in {mode}.", { mode: MODE_LABELS[mode] }), "info");
      return;
    }
    this.kernel.setSettings({ mode });
    this.kernel.notify(t("Mode: {mode}", { mode: MODE_LABELS[mode] }), "success");
    this.stageEl.focus({ preventScroll: true });
  }

  /* ——— Shortcuts & intents ————————————————————————————— */

  private bindShortcuts(): void {
    const apps = this.kernel.listApps();
    this.shortcuts.register("mod+k", {
      label: t("Focus intent bar"),
      group: "System",
      allowInInput: true,
      handler: () => this.commandBar.focus(),
    });
    this.shortcuts.register("mod+shift+t", {
      label: t("Toggle light / dark"),
      group: "Appearance",
      allowInInput: true,
      handler: () => this.toggleTheme(),
    });
    this.shortcuts.register("mod+w", {
      label: t("Close active module"),
      group: "Processes",
      allowInInput: true,
      handler: () => {
        if (!this.kernel.closeApp()) this.kernel.notify(t("No module is open."), "warn");
      },
    });
    this.shortcuts.register("alt+arrowright", {
      label: t("Next module"),
      group: "Navigation",
      handler: () => this.cycleModule(1),
    });
    this.shortcuts.register("alt+arrowleft", {
      label: t("Previous module"),
      group: "Navigation",
      handler: () => this.cycleModule(-1),
    });
    this.shortcuts.register("alt+m", {
      label: t("Cycle intent mode"),
      group: "Workspace",
      allowInInput: true,
      handler: () => this.cycleMode(),
    });
    this.shortcuts.register("alt+p", {
      label: t("Open pipeboard"),
      group: "Workspace",
      allowInInput: true,
      handler: () => openPipeboard(this.kernel),
    });
    this.shortcuts.register("alt+t", {
      label: t("Open time travel"),
      group: "Workspace",
      allowInInput: true,
      handler: () => openTimeline(this.kernel),
    });
    this.shortcuts.register("?", {
      label: t("Show keymap"),
      group: "System",
      handler: () => this.openKeymap(),
    });
    apps.forEach((app, index) => {
      this.shortcuts.register(`alt+${index + 1}`, {
        label: t("Open {name}", { name: app.name }),
        group: "Modules",
        hidden: true,
        allowInInput: true,
        handler: () => this.kernel.launch(app.id),
      });
    });

    const onKeydown = (event: KeyboardEvent): void => {
      this.shortcuts.handle(event);
    };
    window.addEventListener("keydown", onKeydown);
    this.offs.push(() => window.removeEventListener("keydown", onKeydown));
  }

  private cycleModule(direction: 1 | -1): void {
    const apps = this.kernel.listApps();
    if (apps.length === 0) return;
    const current = this.activeAppId ? apps.findIndex((app) => app.id === this.activeAppId) : -1;
    const next = (current + direction + apps.length) % apps.length;
    const app = apps[next];
    if (app) this.kernel.launch(app.id);
  }

  private openKeymap(): void {
    openHelp({
      shortcuts: this.shortcuts.list().filter((binding) => !binding.hidden),
      apps: this.kernel.listApps(),
    });
  }

  private registerIntents(): void {
    this.kernel.intents.register({
      id: "system:pipes",
      title: t("Open pipes"),
      detail: t("Route live outputs between modules"),
      group: "Workspace",
      glyph: "link",
      keywords: ["pipe", "link", "connect", "route", "live", "data"],
      shortcut: "Alt+P",
      priority: 44,
      run: () => openPipeboard(this.kernel),
    });
    this.kernel.intents.register({
      id: "system:timeline",
      title: t("Time travel"),
      detail: t("Browse and restore workspace snapshots"),
      group: "Workspace",
      glyph: "clock",
      keywords: ["history", "snapshot", "undo", "redo", "restore", "time"],
      shortcut: "Alt+T",
      priority: 43,
      run: () => openTimeline(this.kernel),
    });
    this.kernel.intents.register({
      id: "system:keymap",
      title: t("Show keyboard shortcuts"),
      detail: t("Complete keymap for the shell"),
      group: "System",
      glyph: "keyboard",
      keywords: ["keys", "keymap", "help", "reference"],
      shortcut: "?",
      priority: 46,
      run: () => this.openKeymap(),
    });
    this.kernel.intents.register({
      id: "navigation:next",
      title: t("Next module"),
      group: "Processes",
      glyph: "arrow-right",
      keywords: ["cycle", "switch", "next"],
      shortcut: "Alt+ArrowRight",
      priority: 24,
      run: () => this.cycleModule(1),
    });
    this.kernel.intents.register({
      id: "navigation:previous",
      title: t("Previous module"),
      group: "Processes",
      glyph: "chevron-right",
      keywords: ["cycle", "switch", "back"],
      shortcut: "Alt+ArrowLeft",
      priority: 22,
      run: () => this.cycleModule(-1),
    });
    this.kernel.intents.register({
      id: "system:pipes",
      title: t("Open pipeboard"),
      detail: t("Link a module output to another module input"),
      group: "Workspace",
      glyph: "link",
      keywords: ["pipe", "link", "connect", "route", "stream", "live"],
      prefix: "pipe",
      shortcut: "Alt+P",
      priority: 44,
      run: () => openPipeboard(this.kernel),
    });
    this.kernel.intents.register({
      id: "system:timeline",
      title: t("Open time travel"),
      detail: t("Browse and restore workspace snapshots"),
      group: "Workspace",
      glyph: "clock",
      keywords: ["history", "snapshot", "restore", "undo", "redo", "timeline"],
      prefix: "time",
      shortcut: "Alt+T",
      priority: 42,
      run: () => openTimeline(this.kernel),
    });
    this.kernel.intents.register({
      id: "system:mode",
      title: t("Switch intent mode"),
      detail: t("deep · command · canvas"),
      group: "Workspace",
      glyph: "mode",
      keywords: ["mode", "adaptive", "deep", "command", "lab", "canvas", "focus"],
      prefix: "mode",
      prefixAliases: ["modalità", "modo"],
      shortcut: "Alt+M",
      priority: 40,
      run: (arg) => {
        const value = arg.trim().toLowerCase();
        if (!value) {
          this.cycleMode();
          return;
        }
        const mode = MODE_ALIASES[value];
        if (!mode) {
          this.kernel.notify(t("Mode must be deep, command or canvas."), "warn");
          return;
        }
        this.setMode(mode);
      },
    });
    for (const mode of ["deep", "command", "canvas"] as const) {
      this.kernel.intents.register({
        id: `mode:${mode}`,
        title: t("Mode: {mode}", { mode: MODE_LABELS[mode] }),
        detail: MODE_HINTS[mode],
        group: "Workspace",
        glyph: "mode",
        keywords: [mode, "mode", ...(mode === "command" ? ["lab", "terminal"] : [])],
        priority: 18,
        run: () => this.setMode(mode),
      });
    }
  }
}

const MODE_LABELS: Record<Settings["mode"], string> = {
  deep: t("DEEP WORK"),
  command: t("COMMAND / LAB"),
  canvas: t("CANVAS"),
};

const MODE_HINTS: Record<Settings["mode"], string> = {
  deep: t("Quiet chrome, maximum focus on the active module"),
  command: t("Dense workspace, telemetry and pipes within reach"),
  canvas: t("Wide stage, context rail folded away"),
};

const MODE_ALIASES: Record<string, Settings["mode"]> = {
  deep: "deep",
  work: "deep",
  command: "command",
  lab: "command",
  canvas: "canvas",
  profondo: "deep",
  comando: "command",
  tavolo: "canvas",
};
