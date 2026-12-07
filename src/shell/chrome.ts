import type { AppDefinition } from "@/kernel/apps";
import type { Glyph, Settings } from "@/shared/types";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { modLabel } from "@/shared/util";
import { t } from "@/shared/i18n";

export interface ChromeActions {
  launch: (appId: string, params?: Record<string, string>) => void;
  toggleTheme: () => void;
  cycleMode: () => void;
  openPipeboard: () => void;
  openTimeline: () => void;
  openLink: () => void;
}

/** Every element the shell re-renders, handed back once instead of re-queried. */
export interface ChromeRefs {
  header: HTMLElement;
  workspace: HTMLElement;
  stage: HTMLElement;
  layers: HTMLElement;
  empty: HTMLElement;
  widgets: HTMLElement;
  inspectorApp: HTMLElement;
  inspectorHint: HTMLElement;
  traceIndex: HTMLElement;
  traceApp: HTMLElement;
  traceDetail: HTMLElement;
  themeBtn: HTMLButtonElement;
  modeBtn: HTMLButtonElement;
  modeLabel: HTMLElement;
  pipesCount: HTMLElement;
  historyCount: HTMLElement;
  linkCount: HTMLElement;
  linkBtn: HTMLButtonElement;
  clockTime: HTMLElement;
  clockDay: HTMLElement;
  railFoot: HTMLElement;
  railButtons: Map<string, HTMLButtonElement>;
  statModules: HTMLElement;
  statNodes: HTMLElement;
  statEvents: HTMLElement;
  statUptime: HTMLElement;
}

/**
 * Builds the persistent chrome: masthead, module rail, stage frame and context
 * rail. Pure DOM construction — it reads state, never writes it, and every
 * interaction is a callback into the shell.
 */
export function buildChrome(
  apps: AppDefinition[],
  mode: Settings["mode"],
  actions: ChromeActions,
): ChromeRefs {
  const brand = el("div", { className: "brand" }, [
    el("span", { className: "brand-mark", text: t("AETHER") }),
    el("span", { className: "brand-slash", text: "/" }),
    el("span", { className: "brand-os", text: t("OS") }),
    el("span", { className: "brand-ver mono", text: "0.1" }),
  ]);

  const traceIndex = el("span", { className: "trace-index mono", text: "00" });
  const traceApp = el("span", { className: "trace-app", text: t("NO MODULE") });
  const traceDetail = el("span", { className: "trace-detail truncate", text: t("Press the intent bar") });
  const trace = el(
    "div",
    { className: "masthead-trace", attrs: { "aria-live": "polite" } },
    [
      traceIndex,
      el("span", { className: "trace-sep", text: "/" }),
      traceApp,
      traceDetail,
    ],
  );

  const themeBtn = el("button", {
    className: "icon-btn theme-btn",
    attrs: { type: "button", "aria-label": t("Toggle theme") },
  });
  themeBtn.addEventListener("click", () => actions.toggleTheme());

  const clockTime = el("span", { className: "clock-time mono" });
  const clockDay = el("span", { className: "clock-day micro" });

  const modeLabel = el("span", { className: "mode-label", text: t("DEEP WORK") });
  const modeBtn = el("button", {
    className: "mode-chip",
    attrs: {
      type: "button",
      title: t("Switch intent mode (Alt+M)"),
      "aria-label": t("Switch intent mode"),
    },
    dataset: { mode },
  }, [el("span", { className: "mode-led", attrs: { "aria-hidden": "true" } }), modeLabel]);
  modeBtn.addEventListener("click", () => actions.cycleMode());

  const pipesCount = el("span", { className: "tool-count mono", text: "0" });
  const pipesBtn = el("button", {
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
    pipesCount,
  ]);
  pipesBtn.addEventListener("click", () => actions.openPipeboard());

  const historyCount = el("span", { className: "tool-count mono", text: "1" });
  const historyBtn = el("button", {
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
    historyCount,
  ]);
  historyBtn.addEventListener("click", () => actions.openTimeline());

  const linkCount = el("span", { className: "tool-count mono", text: "0" });
  const linkBtn = el("button", {
    className: "tool-chip link-chip",
    attrs: {
      type: "button",
      title: t("Sessions sharing this workspace"),
      "aria-label": t("Sessions sharing this workspace"),
    },
    dataset: { tool: "link", state: "solo" },
  }, [
    el("span", { className: "tool-glyph", html: icon("link", 13) }),
    el("span", { className: "tool-label", text: t("Link") }),
    linkCount,
  ]);
  linkBtn.addEventListener("click", () => actions.openLink());

  const header = el("header", { className: "masthead" }, [
    brand,
    trace,
    el("div", { className: "masthead-tools" }, [
      modeBtn,
      pipesBtn,
      historyBtn,
      linkBtn,
      themeBtn,
      el("div", { className: "clock" }, [clockTime, clockDay]),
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
  const railButtons = new Map<string, HTMLButtonElement>();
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
    button.addEventListener("click", () => actions.launch(app.id));
    // Drag a file from Files onto a module: it opens there, with that path.
    button.addEventListener("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("application/x-aether-path")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      button.dataset.dropping = "true";
    });
    button.addEventListener("dragleave", () => {
      delete button.dataset.dropping;
    });
    button.addEventListener("drop", (event) => {
      delete button.dataset.dropping;
      const path = event.dataTransfer?.getData("application/x-aether-path");
      if (!path) return;
      event.preventDefault();
      actions.launch(app.id, { path });
    });
    railButtons.set(app.id, button);
    railList.append(button);
  });

  const railFoot = el("span", {
    className: "rail-foot mono",
    text: `00/${String(apps.length).padStart(2, "0")}`,
  });

  const rail = el("nav", { className: "rail", attrs: { "aria-label": t("Modules") } }, [
    el("span", { className: "rail-label micro", text: t("Mod") }),
    railList,
    el("div", { className: "rail-base" }, [
      el("span", { className: "rail-led", attrs: { "aria-hidden": "true" } }),
      railFoot,
    ]),
  ]);

  const empty = buildEmptyStage(actions, apps.length);
  const layers = el("div", { className: "stage-layers" });
  const stage = el(
    "section",
    {
      className: "stage",
      attrs: { "aria-label": t("Workspace stage"), tabindex: "-1", id: "aether-stage" },
    },
    [empty, layers],
  );

  const widgets = el("div", { className: "inspector-widgets" });
  const inspectorApp = el("span", { className: "inspector-app mono", text: "—" });
  const inspectorHint = el("p", {
    className: "inspector-empty",
    text: t("Focus a module to see its contextual signals."),
  });
  const statModules = el("dd", { className: "mono" });
  const statNodes = el("dd", { className: "mono" });
  const statEvents = el("dd", { className: "mono" });
  const statUptime = el("dd", { className: "mono" });

  const sessionDl = el("dl", { className: "session-stats" }, [
    sessionRow(t("Modules"), statModules),
    sessionRow(t("VFS nodes"), statNodes),
    sessionRow(t("Bus events"), statEvents),
    sessionRow(t("Uptime"), statUptime),
  ]);

  const inspector = el(
    "aside",
    { className: "inspector", attrs: { "aria-label": t("Context and session") } },
    [
      el("div", { className: "inspector-head" }, [
        el("span", { className: "micro", text: t("Context") }),
        inspectorApp,
      ]),
      widgets,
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

  const workspace = el("main", { className: "workspace" }, [rail, stage, inspector]);

  return {
    header,
    workspace,
    stage,
    layers,
    empty,
    widgets,
    inspectorApp,
    inspectorHint,
    traceIndex,
    traceApp,
    traceDetail,
    themeBtn,
    modeBtn,
    modeLabel,
    pipesCount,
    historyCount,
    linkCount,
    linkBtn,
    clockTime,
    clockDay,
    railFoot,
    railButtons,
    statModules,
    statNodes,
    statEvents,
    statUptime,
  };
}

function sessionRow(label: string, value: HTMLElement): HTMLElement {
  return el("div", { className: "session-row" }, [
    el("dt", { className: "session-label", text: label }),
    value,
  ]);
}

const EMPTY_STAGE_GLYPHS: Record<string, Glyph> = { notes: "notes", files: "files" };

function buildEmptyStage(actions: ChromeActions, moduleCount: number): HTMLElement {
  const open = (appId: string) => {
    const glyph = EMPTY_STAGE_GLYPHS[appId] ?? "terminal";
    const label = `${appId.slice(0, 1).toUpperCase()}${appId.slice(1)}`;
    return el("button", {
      className: "btn",
      html: `${icon(glyph, 14)}<span>${label}</span>`,
      attrs: { type: "button" },
    });
  };

  const notes = open("notes");
  notes.dataset.variant = "accent";
  notes.addEventListener("click", () => actions.launch("notes"));
  const files = open("files");
  files.addEventListener("click", () => actions.launch("files"));
  const terminal = open("terminal");
  terminal.addEventListener("click", () => actions.launch("terminal"));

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
      // Derived, not written down: adding a module must not make the hint lie.
      el("kbd", { className: "kbd", text: t("Alt 1–{last}", { last: moduleCount }) }),
      el("span", { text: t("modules") }),
      el("span", { className: "stage-key-sep", text: "·" }),
      el("kbd", { className: "kbd", text: "?" }),
      el("span", { text: t("keymap") }),
    ]),
  ]);
}
