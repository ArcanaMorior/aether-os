import type { AppContext, AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import type { ProcessRecord, Widget } from "@/shared/types";
import { clear, el } from "@/design/dom";
import { icon } from "@/design/icons";
import { modLabel } from "@/shared/util";
import { t } from "@/shared/i18n";
import type { Halo } from "./halo";

export interface Layer {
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

/** What the stage needs from the shell it lives in. */
export interface StageHost {
  kernel: Kernel;
  halo: Halo;
  /** Element that holds the layers. */
  container: HTMLElement;
  isActive: (appId: string) => boolean;
  /** A pinned layer stays visible next to the active one (split stage). */
  isPinned: (appId: string) => boolean;
  onWidgets: (appId: string, widgets: Widget[]) => void;
  onTitle: (appId: string, title: string) => void;
  onRemoved: (appId: string) => void;
}

/** Read-only projection of a layer, for trace and inspector rendering. */
export interface LayerView {
  index: number;
  name: string;
  title: string;
}

/**
 * Owns module layers: mounting, lazy loading, the AppContext handed to a
 * module, and teardown. It never touches chrome outside the layer element.
 */
export class Stage {
  private readonly layers = new Map<string, Layer>();

  constructor(private readonly host: StageHost) {}

  get(appId: string): Layer | undefined {
    return this.layers.get(appId);
  }

  has(appId: string): boolean {
    return this.layers.has(appId);
  }

  view(appId: string): LayerView | undefined {
    const layer = this.layers.get(appId);
    if (!layer) return undefined;
    return {
      index: layer.index,
      name: layer.def.name,
      title: layer.titleEl.textContent ?? layer.def.name,
    };
  }

  mount(process: ProcessRecord): void {
    if (this.layers.has(process.appId)) return;
    const def = this.host.kernel.getApp(process.appId);
    if (!def) return;
    const index = this.host.kernel.listApps().findIndex((app) => app.id === def.id) + 1;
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
    closeBtn.addEventListener("click", () => this.host.kernel.closeApp(def.id));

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
    this.host.container.append(section);
    this.syncStates();
    void this.load(layer);
  }

  remove(appId: string): void {
    const layer = this.layers.get(appId);
    if (!layer) return;
    this.host.kernel.pipes.removeApp(appId);
    this.host.halo.hide();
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
    this.host.onRemoved(appId);
  }

  /** Applies new visible params to a live layer, notifying its listeners. */
  applyParams(appId: string, params: Record<string, string>): void {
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
  }

  syncStates(): void {
    for (const [appId, layer] of this.layers) {
      const active = this.host.isActive(appId);
      const pinned = !active && this.host.isPinned(appId);
      layer.section.dataset.state = active ? "active" : pinned ? "pinned" : "background";
      layer.section.inert = !active && !pinned;
      layer.section.setAttribute("aria-hidden", String(!active && !pinned));
    }
  }

  private async load(layer: Layer): Promise<void> {
    try {
      const module = await layer.def.load();
      if (layer.aborter.signal.aborted || !this.host.kernel.processes.get(layer.appId)) return;
      clear(layer.body);
      const ctx = this.context(layer);
      const cleanup = module.mount(ctx);
      if (typeof cleanup === "function") layer.cleanup = cleanup;
      layer.ready = true;
      layer.body.dataset.ready = "true";
    } catch (error) {
      if (layer.aborter.signal.aborted) return;
      console.error(`[aether] module ${layer.appId} failed`, error);
      clear(layer.body);
      layer.body.append(this.errorPanel(layer, error));
      this.host.kernel.notify(t("{name} failed to load.", { name: layer.def.name }), "error");
    }
  }

  private errorPanel(layer: Layer, error: unknown): HTMLElement {
    const retry = el("button", {
      className: "btn",
      text: t("Retry module"),
      attrs: { type: "button" },
    });
    retry.addEventListener("click", () => {
      const params = { ...layer.params };
      this.host.kernel.closeApp(layer.appId);
      this.host.kernel.launch(layer.appId, params);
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

  private context(layer: Layer): AppContext {
    const kernel = this.host.kernel;
    const isActive = (): boolean => this.host.isActive(layer.appId);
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
        show: (request) => this.host.halo.show({ ...request, source: layer.appId }),
        hide: () => this.host.halo.hide(),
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
        if (isActive()) this.host.onTitle(layer.appId, value);
      },
      setWidgets: (widgets) => {
        this.host.onWidgets(layer.appId, [...widgets]);
      },
      notify: (message, tone = "info") => kernel.notify(message, tone),
      onParams: (listener) => {
        layer.paramListeners.add(listener);
        return () => layer.paramListeners.delete(listener);
      },
      isActive,
      onVisibility: (listener) => {
        listener(isActive());
        return kernel.bus.on("process:state", (event) => {
          if (event.appId === layer.appId) listener(event.state === "active");
        });
      },
    };
  }
}
