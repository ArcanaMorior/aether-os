import type { Kernel } from "@/kernel/kernel";
import type { Settings, Widget } from "@/shared/types";
import { clear, el, setText } from "@/design/dom";
import { ShortcutManager } from "@/kernel/shortcuts";
import { t } from "@/shared/i18n";
import { CommandBar, type BarSenses } from "./command-bar";
import { ToastStack } from "./toasts";
import { Halo } from "./halo";
import { Appearance } from "./appearance";
import { buildChrome, type ChromeRefs } from "./chrome";
import {
  bindShortcuts,
  openKeymap as showKeymap,
  registerIntents,
  type CommandWiring,
} from "./commands";
import { ConsoleLine, startClock, startSessionStats, updateSessionStats } from "./session";
import { Stage } from "./stage";
import { openPipeboardLazy, openTimelineLazy } from "./overlays";
import "./shell.css";

/**
 * Presentation orchestrator. It mirrors kernel events into the stage and the
 * chrome, and owns no domain state of its own beyond ephemeral view bookkeeping.
 *
 * The heavy lifting lives next door: `chrome` builds the DOM, `stage` owns the
 * module layers, `appearance` paints the document, `commands` holds the keymap
 * and the intent registry, `session` the clock and counters.
 */
export class Shell {
  private readonly kernel: Kernel;
  private readonly commandBar: CommandBar;
  /** The console line: counters at rest, receipts right after an action. */
  private readonly consoleLine: ConsoleLine;
  private readonly toasts: ToastStack;
  private readonly halo: Halo;
  private readonly shortcuts = new ShortcutManager();
  private readonly media = window.matchMedia("(prefers-color-scheme: dark)");
  private readonly widgets = new Map<string, Widget[]>();
  private readonly offs: Array<() => void> = [];
  private readonly timers: Array<ReturnType<typeof setInterval>> = [];
  private readonly chrome: ChromeRefs;
  private readonly stage: Stage;
  private readonly appearance: Appearance;
  private readonly wiring: CommandWiring;
  private readonly root: HTMLElement;
  private readonly scrubHost: HTMLElement;
  private readonly instrumentsHost: HTMLElement;
  private disposeScrubber: (() => void) | null = null;
  private disposeInstruments: (() => void) | null = null;
  private lastLinkPeers = 0;
  /** The companion module shown beside the active one, when the stage is split. */
  private pinnedAppId: string | null = null;

  constructor(kernel: Kernel, mount: HTMLElement) {
    this.kernel = kernel;
    this.commandBar = new CommandBar(kernel);
    this.consoleLine = new ConsoleLine((text) => this.commandBar.setStats(text));
    this.toasts = new ToastStack(kernel);
    this.halo = new Halo(kernel);

    this.chrome = buildChrome(kernel.listApps(), kernel.settings.mode, {
      launch: (appId, params) => kernel.launch(appId, params ?? {}),
      toggleTheme: () => this.toggleTheme(),
      cycleMode: () => this.cycleMode(),
      openPipeboard: () => void openPipeboardLazy(kernel),
      openTimeline: () => void openTimelineLazy(kernel),
      openLink: () => this.describeLink(),
    });

    this.stage = new Stage({
      kernel,
      halo: this.halo,
      container: this.chrome.layers,
      isActive: (appId) => this.activeAppId === appId,
      isPinned: (appId) => this.pinnedAppId === appId,
      onWidgets: (appId, widgets) => {
        this.widgets.set(appId, widgets);
        if (this.activeAppId === appId) this.renderInspector();
      },
      onTitle: (appId, value) => {
        if (this.activeAppId !== appId) return;
        this.updateTrace();
        document.title = `${value} — AETHER`;
      },
      onRemoved: (appId) => {
        this.widgets.delete(appId);
      },
    });

    this.appearance = new Appearance(
      kernel,
      this.media,
      {
        themeBtn: this.chrome.themeBtn,
        modeBtn: this.chrome.modeBtn,
        modeLabel: this.chrome.modeLabel,
        stage: this.chrome.stage,
      },
      () => this.refreshToolCounts(),
    );

    this.wiring = {
      kernel,
      commandBar: this.commandBar,
      shortcuts: this.shortcuts,
      actions: {
        toggleTheme: () => this.toggleTheme(),
        cycleMode: (direction = 1) => this.cycleMode(direction),
        setMode: (mode) => this.setMode(mode),
        cycleModule: (direction) => this.cycleModule(direction),
        openKeymap: () => this.openKeymap(),
        describeLink: () => this.describeLink(),
      },
    };

    this.scrubHost = el("div", { className: "scrubber-host" });
    this.instrumentsHost = el("div", { className: "instruments-host" });
    this.root = el("div", { className: "aether" }, [
      this.chrome.header,
      this.chrome.workspace,
      this.scrubHost,
      this.instrumentsHost,
      this.commandBar.element,
      this.toasts.element,
    ]);
    mount.append(this.root);
    // The rail is chrome, not boot-critical: its module and stylesheet load
    // right after the shell exists, so they stay out of the entry chunk.
    void import("./scrubber").then(({ mountScrubber }) => {
      if (!this.root.isConnected) return;
      this.disposeScrubber = mountScrubber(this.scrubHost, {
        kernel,
        openTimeline: () => void openTimelineLazy(kernel),
      });
    });
    // One dock for everything pinned: queries and live flows together.
    void import("./instruments").then(({ mountInstruments }) => {
      if (!this.root.isConnected) return;
      this.disposeInstruments = mountInstruments(this.instrumentsHost, {
        kernel,
        openPipeboard: () => void openPipeboardLazy(kernel),
      });
    });
    this.renderInspector();

    this.bindKernel();
    this.offs.push(bindShortcuts(this.wiring));
    registerIntents(this.wiring);
    this.applySettings(kernel.settings);
    startClock(this.chrome, this.timers);
    startSessionStats(kernel, this.chrome, this.consoleLine, this.timers);
    this.syncRail();
    this.renderEmpty();
    this.renderLink(this.kernel.link.peers);
  }

  /** What the senses need to write a receipt: the console line, nothing else. */
  get receipt(): (text: string, holdMs?: number) => void {
    return (text, holdMs) => this.consoleLine.say(text, holdMs);
  }

  /** What the senses need to give the bar its two hooks. */
  get senses(): (senses: BarSenses) => void {
    return (senses) => this.commandBar.setSenses(senses);
  }

  dispose(): void {
    this.disposeScrubber?.();
    this.disposeScrubber = null;
    this.disposeInstruments?.();
    this.disposeInstruments = null;
    for (const off of this.offs) off();
    for (const timer of this.timers) clearInterval(timer);
    this.commandBar.dispose();
    this.toasts.dispose();
    this.halo.dispose();
    this.root.remove();
  }

  /**
   * Split the stage: the active module keeps the left side, the pinned one the
   * right. `null` restores the single-surface posture.
   */
  setSplit(appId: string | null): string | null {
    if (appId === null) {
      this.pinnedAppId = null;
      this.chrome.stage.removeAttribute("data-split");
      this.stage.syncStates();
      return null;
    }
    const def = this.kernel.getApp(appId);
    if (!def) return `Unknown module: ${appId}`;
    if (appId === this.activeAppId) return `Choose a module other than the active one.`;
    const previous = this.activeAppId;
    // Opening a module focuses it; the pin has to give focus back, or "split"
    // would just be "switch".
    if (this.kernel.launch(appId) === null) return `Could not open ${def.name}`;
    this.pinnedAppId = appId;
    if (previous) this.kernel.focus(previous);
    this.chrome.stage.dataset.split = "true";
    this.stage.syncStates();
    return null;
  }

  /** The active module lives in the process manager — one owner, not two. */
  private get activeAppId(): string | null {
    return this.kernel.processes.activeAppId;
  }

  /* ——— Kernel wiring ————————————————————————————————————— */

  private bindKernel(): void {
    const { bus } = this.kernel;
    this.offs.push(
      bus.on("kernel:ready", () => {
        this.applySettings(this.kernel.settings);
        this.syncRail();
        this.refreshSessionStats();
      }),
      bus.on("kernel:reset", () => {
        this.applySettings(this.kernel.settings);
        this.refreshSessionStats();
      }),
      bus.on("process:spawn", ({ process }) => {
        this.stage.mount(process);
        this.syncRail();
        this.refreshSessionStats();
      }),
      bus.on("process:focus", () => {
        this.stage.syncStates();
        this.syncRail();
        this.updateTrace();
        this.renderInspector();
        this.renderEmpty();
      }),
      bus.on("process:state", () => {
        this.stage.syncStates();
        this.syncRail();
      }),
      bus.on("process:params", ({ appId, params }) => {
        this.stage.applyParams(appId, params);
      }),
      bus.on("process:close", ({ appId }) => {
        if (this.pinnedAppId === appId) this.setSplit(null);
        this.stage.remove(appId);
        this.syncRail();
        this.refreshSessionStats();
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
      bus.on("ui:split", ({ appId }) => {
        const error = this.setSplit(appId);
        if (error) this.kernel.notify(error, "warn");
        else if (appId) this.kernel.notify(t("Stage split: {name} on the right.", { name: appId }), "info");
      }),
      bus.on("link:peers", ({ peers }) => {
        this.renderLink(peers);
      }),
    );

    const onScheme = (): void => {
      if (this.kernel.settings.theme === "system") this.applySettings(this.kernel.settings);
    };
    this.media.addEventListener("change", onScheme);
    this.offs.push(() => this.media.removeEventListener("change", onScheme));
  }

  private updateToolCounts(pipeLinks?: number, historyEntries?: number): void {
    if (pipeLinks !== undefined) setText(this.chrome.pipesCount, String(pipeLinks));
    if (historyEntries !== undefined) setText(this.chrome.historyCount, String(historyEntries));
  }

  /** Reads both counts from the kernel — what the settings and stats pass need. */
  /** Presence chip: how many sessions share this workspace right now. */
  private renderLink(peers: number): void {
    setText(this.chrome.linkCount, String(peers));
    this.chrome.linkBtn.dataset.state = peers > 0 ? "linked" : "solo";
    const joined = peers > this.lastLinkPeers;
    this.lastLinkPeers = peers;
    if (joined && peers > 0) {
      this.kernel.notify(
        t("{peers} other session(s) now share this workspace.", { peers }),
        "info",
      );
    }
  }

  private describeLink(): void {
    const { link } = this.kernel;
    if (!link.available) {
      this.kernel.notify(t("Linked sessions are not supported by this browser."), "warn");
      return;
    }
    const conflicts = link.mergedConflicts;
    this.kernel.notify(
      conflicts > 0
        ? t("{peers} peer session(s) · {ops} change(s) mirrored · {conflicts} merge(s) with markers", {
            peers: link.peers,
            ops: link.mirroredOps,
            conflicts,
          })
        : t("{peers} peer session(s) · {ops} change(s) mirrored", {
            peers: link.peers,
            ops: link.mirroredOps,
          }),
      link.peers > 0 ? "success" : "info",
    );
  }

  private refreshToolCounts(): void {
    this.updateToolCounts(
      this.kernel.pipes.getState().links.length,
      this.kernel.history.timeline().entries.length,
    );
  }

  private refreshSessionStats(): void {
    updateSessionStats(this.kernel, this.chrome, this.consoleLine);
  }

  private syncRail(): void {
    const processes = this.kernel.processes.list();
    for (const [appId, button] of this.chrome.railButtons) {
      const active = appId === this.activeAppId;
      const open = Boolean(this.kernel.processes.get(appId));
      button.dataset.active = String(active);
      button.dataset.open = String(open);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    setText(
      this.chrome.railFoot,
      `${String(processes.length).padStart(2, "0")}/${String(this.chrome.railButtons.size).padStart(2, "0")}`,
    );
  }

  private updateTrace(): void {
    const view = this.activeAppId ? this.stage.view(this.activeAppId) : undefined;
    if (!view) {
      setText(this.chrome.traceIndex, "00");
      setText(this.chrome.traceApp, "NO MODULE");
      setText(this.chrome.traceDetail, "Press the intent bar");
      document.title = "AETHER";
      return;
    }
    setText(this.chrome.traceIndex, String(view.index).padStart(2, "0"));
    setText(this.chrome.traceApp, view.name.toUpperCase());
    setText(this.chrome.traceDetail, view.title);
    document.title = `${view.title} — AETHER`;
  }

  private renderEmpty(): void {
    this.chrome.empty.hidden = this.activeAppId !== null;
  }

  private renderInspector(): void {
    const view = this.activeAppId ? this.stage.view(this.activeAppId) : undefined;
    setText(this.chrome.inspectorApp, view ? view.name.toUpperCase() : "—");
    clear(this.chrome.widgets);
    if (!view) {
      this.chrome.widgets.append(this.chrome.inspectorHint);
      return;
    }
    const widgets = this.widgets.get(this.activeAppId ?? "") ?? [];
    if (widgets.length === 0) {
      this.chrome.widgets.append(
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
      this.chrome.widgets.append(card);
    }
  }

  /* ——— Appearance & navigation ————————————————————————— */

  private applySettings(settings: Settings): void {
    this.appearance.applySettings(settings);
  }

  private toggleTheme(): void {
    this.appearance.toggleTheme();
  }

  private cycleMode(direction: 1 | -1 = 1): void {
    this.appearance.cycleMode(direction);
  }

  private setMode(mode: Settings["mode"]): void {
    this.appearance.setMode(mode);
  }

  private openKeymap(): void {
    showKeymap(this.wiring);
  }

  private cycleModule(direction: 1 | -1): void {
    const apps = this.kernel.listApps();
    if (apps.length === 0) return;
    const current = this.activeAppId ? apps.findIndex((app) => app.id === this.activeAppId) : -1;
    const next = (current + direction + apps.length) % apps.length;
    const app = apps[next];
    if (app) this.kernel.launch(app.id);
  }
}
