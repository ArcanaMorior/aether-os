import type { AppContext, AppModule } from "@/kernel/apps";
import type { Accent, Density, ThemeMode, WorkspaceMode } from "@/shared/types";
import { applyThemePack, getSavedThemePack, saveThemePack, THEME_PACKS } from "@/design/theme";
import { clear, el } from "@/design/dom";
import { icon } from "@/design/icons";
import { AETHER_VERSION } from "@/kernel/kernel";
import { formatBytes, formatDuration } from "@/shared/util";
import "./settings.css";

const THEMES: Array<{ id: ThemeMode; label: string }> = [
  { id: "system", label: "System" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

const ACCENTS: Array<{ id: Accent; label: string }> = [
  { id: "signal", label: "Signal" },
  { id: "cobalt", label: "Cobalt" },
  { id: "moss", label: "Moss" },
  { id: "amber", label: "Amber" },
];

const DENSITIES: Array<{ id: Density; label: string }> = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
];

const MODES: Array<{ id: WorkspaceMode; label: string }> = [
  { id: "deep", label: "Deep work" },
  { id: "command", label: "Command / Lab" },
  { id: "canvas", label: "Canvas" },
];

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  let resetArmed = false;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingImport: { name: string; text: string } | null = null;
  let importTimer: ReturnType<typeof setTimeout> | undefined;

  const themeGroup = el("div", { className: "segmented", attrs: { role: "group", "aria-label": "Theme" } });
  const densityGroup = el("div", {
    className: "segmented",
    attrs: { role: "group", "aria-label": "Density" },
  });
  const accentGrid = el("div", { className: "accent-grid", attrs: { role: "group", "aria-label": "Accent" } });
  const modeGroup = el("div", { className: "segmented", attrs: { role: "group", "aria-label": "Workspace mode" } });
  const packGrid = el("div", { className: "theme-pack-grid", attrs: { role: "group", "aria-label": "Theme pack" } });
  const packButtons = new Map<string, HTMLButtonElement>();
  let activePack = getSavedThemePack();
  const motionSwitch = el("button", {
    className: "switch",
    attrs: { type: "button", role: "switch", "aria-checked": "false", "aria-label": "Reduce motion" },
  }, [el("span", { className: "switch-knob" })]);
  const statsEl = el("dl", { className: "settings-stats" });
  const resetBtn = el("button", {
    className: "btn",
    html: `${icon("trash", 14)}<span>Reset workspace…</span>`,
    attrs: { type: "button" },
  });
  const exportBtn = el("button", {
    className: "btn",
    html: `${icon("download", 14)}<span>Export JSON</span>`,
    attrs: { type: "button" },
  });
  const importBtn = el("button", {
    className: "btn",
    html: `${icon("upload", 14)}<span>Import JSON…</span>`,
    attrs: { type: "button" },
  });
  const fileInput = el("input", {
    className: "settings-file-input",
    attrs: { type: "file", accept: "application/json,.json", hidden: true },
  });
  const importStatus = el("p", {
    className: "settings-import-status faint",
    attrs: { role: "status", "aria-live": "polite" },
  });
  const resetSection = el("section", { className: "settings-card settings-danger" }, []);
  const aboutEl = el("div", { className: "settings-about" });

  const themeButtons = new Map<ThemeMode, HTMLButtonElement>();
  for (const theme of THEMES) {
    const button = el("button", {
      className: "segment",
      text: theme.label,
      attrs: { type: "button" },
      dataset: { option: theme.id },
    });
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => kernel.setSettings({ theme: theme.id }));
    themeButtons.set(theme.id, button);
    themeGroup.append(button);
  }

  const densityButtons = new Map<Density, HTMLButtonElement>();
  for (const density of DENSITIES) {
    const button = el("button", {
      className: "segment",
      text: density.label,
      attrs: { type: "button" },
      dataset: { option: density.id },
    });
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => kernel.setSettings({ density: density.id }));
    densityButtons.set(density.id, button);
    densityGroup.append(button);
  }

  const accentButtons = new Map<Accent, HTMLButtonElement>();
  for (const accent of ACCENTS) {
    const button = el("button", {
      className: "accent-button",
      attrs: { type: "button", "aria-label": `${accent.label} accent` },
      dataset: { accent: accent.id },
    }, [
      el("span", { className: "accent-dot" }),
      el("span", { className: "accent-label", text: accent.label }),
      el("span", { className: "accent-check", html: icon("check", 13) }),
    ]);
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => kernel.setSettings({ accent: accent.id }));
    accentButtons.set(accent.id, button);
    accentGrid.append(button);
  }

  const modeButtons = new Map<WorkspaceMode, HTMLButtonElement>();
  for (const mode of MODES) {
    const button = el("button", {
      className: "segment",
      text: mode.label,
      attrs: { type: "button" },
      dataset: { option: mode.id },
    });
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => kernel.setSettings({ mode: mode.id }));
    modeButtons.set(mode.id, button);
    modeGroup.append(button);
  }

  motionSwitch.addEventListener("click", () => {
    kernel.setSettings({ reduceMotion: !kernel.settings.reduceMotion });
  });

  const currentAppearance = (): "dark" | "light" => {
    if (kernel.settings.theme === "dark" || kernel.settings.theme === "light") {
      return kernel.settings.theme;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };

  const syncPacks = (): void => {
    for (const [id, button] of packButtons) {
      button.setAttribute("aria-pressed", String(activePack === id));
      button.dataset.active = String(activePack === id);
    }
  };

  for (const pack of THEME_PACKS) {
    const swatch = el("span", { className: "pack-swatch" }, [
      el("span", {
        className: "pack-swatch-half",
        attrs: { style: `background:${pack.dark["--surface"] ?? "#101012"}` },
      }),
      el("span", {
        className: "pack-swatch-half",
        attrs: { style: `background:${pack.light["--surface"] ?? "#fbf9f4"}` },
      }),
    ]);
    const button = el("button", { className: "theme-pack-button", attrs: { type: "button" } }, [
      swatch,
      el("span", { className: "theme-pack-text" }, [
        el("span", { className: "theme-pack-label", text: pack.label }),
        el("span", { className: "theme-pack-description", text: pack.description }),
      ]),
      el("span", { className: "accent-check", html: icon("check", 13) }),
    ]);
    button.setAttribute("aria-pressed", "false");
    button.setAttribute(
      "aria-label",
      `${pack.label} theme pack. ${pack.description}`,
    );
    const preview = (): void => {
      if (activePack !== pack.id) applyThemePack(pack.id, currentAppearance());
    };
    const restore = (): void => {
      applyThemePack(activePack, currentAppearance());
    };
    button.addEventListener("pointerenter", preview);
    button.addEventListener("pointerleave", restore);
    button.addEventListener("focus", preview);
    button.addEventListener("blur", restore);
    button.addEventListener("click", () => {
      activePack = pack.id;
      saveThemePack(pack.id);
      applyThemePack(pack.id, currentAppearance());
      syncPacks();
      const background = getComputedStyle(document.documentElement)
        .getPropertyValue("--bg")
        .trim();
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", background || "#0a0a0b");
    });
    packButtons.set(pack.id, button);
    packGrid.append(button);
  }
  syncPacks();

  const clearPendingImport = (): void => {
    pendingImport = null;
    if (importTimer !== undefined) clearTimeout(importTimer);
    importTimer = undefined;
    importBtn.removeAttribute("data-variant");
    importBtn.innerHTML = `${icon("upload", 14)}<span>Import JSON…</span>`;
    importStatus.textContent = "";
  };

  importBtn.addEventListener("click", () => {
    if (!pendingImport) {
      fileInput.click();
      return;
    }
    const snapshot = pendingImport;
    clearPendingImport();
    const result = kernel.importWorkspace(snapshot.text);
    if (!result.ok) {
      importStatus.textContent = `Import failed: ${result.error}`;
      kernel.notify(`Import failed: ${result.error}`, "error");
    }
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      importStatus.textContent = "That file is larger than the 5 MB import limit.";
      kernel.notify("Import failed: file is larger than 5 MB.", "error");
      return;
    }
    try {
      const text = await readTextFile(file);
      pendingImport = { name: file.name, text };
      importBtn.dataset.variant = "danger";
      importBtn.innerHTML = `${icon("alert", 14)}<span>Replace with ${file.name}?</span>`;
      importStatus.textContent =
        "Click again to replace the current workspace. Export a backup first if it matters.";
      if (importTimer !== undefined) clearTimeout(importTimer);
      importTimer = setTimeout(clearPendingImport, 7000);
    } catch {
      importStatus.textContent = "Could not read that file.";
      kernel.notify("Import failed: the file could not be read.", "error");
    }
  });

  resetBtn.addEventListener("click", () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.dataset.variant = "danger";
      resetBtn.innerHTML = `${icon("alert", 14)}<span>Confirm reset: erase everything</span>`;
      if (resetTimer !== undefined) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.removeAttribute("data-variant");
        resetBtn.innerHTML = `${icon("trash", 14)}<span>Reset workspace…</span>`;
      }, 4000);
      return;
    }
    if (resetTimer !== undefined) clearTimeout(resetTimer);
    kernel.resetWorkspace();
  });

  exportBtn.addEventListener("click", () => {
    try {
      const data = kernel.exportWorkspace();
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = el("a", {
        attrs: { href: url, download: "aether-workspace.json" },
      });
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      ctx.notify("Workspace exported as JSON.", "success");
    } catch (error) {
      ctx.notify(`Export failed: ${(error as Error).message}`, "error");
    }
  });

  resetSection.append(
    el("div", { className: "settings-card-head" }, [
      el("span", { className: "micro", text: "Data & danger zone" }),
    ]),
    el("p", {
      className: "settings-copy",
      text: "Export a JSON backup, or import one. Import replaces the whole virtual file system and the session; it asks for a second click and never accepts a malformed or oversized file.",
    }),
    el("div", { className: "settings-actions" }, [exportBtn, importBtn, fileInput]),
    importStatus,
    el("p", {
      className: "settings-copy",
      text: "Reset replaces the entire virtual file system with the seed content and restores default appearance. It cannot be undone; export first if the workspace matters.",
    }),
    el("div", { className: "settings-actions" }, [resetBtn]),
  );

  const root = el("div", { className: "app settings-app" }, [
    el("div", { className: "settings-scroll" }, [
      el("header", { className: "settings-head" }, [
        el("span", { className: "micro", text: "Config" }),
        el("h2", { className: "settings-heading", text: "System settings" }),
        el("p", {
          className: "settings-lede",
          text: "Appearance is a token layer, not a skin. Mode changes how the shell behaves; both apply instantly and persist locally.",
        }),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: "Intent mode" }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Workspace posture" }),
            el("span", {
              className: "settings-field-hint",
              text: "Deep work removes context and softens chrome; canvas maximises the stage; command keeps every instrument visible.",
            }),
          ]),
          modeGroup,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: "Appearance" }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Theme" }),
            el("span", { className: "settings-field-hint", text: "Follow the OS or pin a preference." }),
          ]),
          themeGroup,
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Accent" }),
            el("span", { className: "settings-field-hint", text: "Four calibrated signal colours." }),
          ]),
          accentGrid,
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Density" }),
            el("span", { className: "settings-field-hint", text: "Row height and control rhythm." }),
          ]),
          densityGroup,
        ]),
        el("div", { className: "settings-field settings-field--row" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Reduce motion" }),
            el("span", {
              className: "settings-field-hint",
              text: "Overrides transitions on top of the OS setting.",
            }),
          ]),
          motionSwitch,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: "Theme pack" }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: "Palette overlay" }),
            el("span", {
              className: "settings-field-hint",
              text: "Packs change neutrals only; accent and semantics stay token-driven.",
            }),
          ]),
          packGrid,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: "Workspace" }),
        ]),
        statsEl,
      ]),
      resetSection,
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: "About" }),
        ]),
        aboutEl,
      ]),
    ]),
  ]);
  ctx.root.append(root);

  const sync = (): void => {
    const settings = kernel.settings;
    for (const [id, button] of themeButtons) {
      button.setAttribute("aria-pressed", String(settings.theme === id));
      button.dataset.active = String(settings.theme === id);
    }
    for (const [id, button] of densityButtons) {
      button.setAttribute("aria-pressed", String(settings.density === id));
      button.dataset.active = String(settings.density === id);
    }
    for (const [id, button] of accentButtons) {
      button.setAttribute("aria-pressed", String(settings.accent === id));
      button.dataset.active = String(settings.accent === id);
    }
    for (const [id, button] of modeButtons) {
      button.setAttribute("aria-pressed", String(settings.mode === id));
      button.dataset.active = String(settings.mode === id);
    }
    motionSwitch.setAttribute("aria-checked", String(settings.reduceMotion));
    motionSwitch.dataset.on = String(settings.reduceMotion);
    syncPacks();
  };

  const renderStats = (): void => {
    const rows: Array<[string, string]> = [
      ["Version", `AETHER OS ${AETHER_VERSION}`],
      ["Modules running", String(kernel.processes.list().length)],
      ["Filesystem nodes", String(kernel.fs.nodeCount)],
      ["Workspace size", formatBytes(kernel.fs.byteSize)],
      ["Bus events", String(kernel.bus.emissions)],
      ["Live pipes", String(kernel.pipes.getState().links.length)],
      ["History states", String(kernel.history.timeline().entries.length)],
      ["Uptime", formatDuration(kernel.uptimeMs)],
    ];
    clear(statsEl);
    for (const [label, value] of rows) {
      statsEl.append(
        el("div", { className: "settings-stat" }, [
          el("dt", { className: "settings-stat-label", text: label }),
          el("dd", { className: "settings-stat-value mono", text: value }),
        ]),
      );
    }
  };

  clear(aboutEl);
  aboutEl.append(
    el("p", {
      className: "settings-copy",
      text: "A spatial, intent-driven workspace built as an operating-system exercise. Zero runtime dependencies; the kernel, shell and modules are separated by contract.",
    }),
    el("div", { className: "settings-about-grid" }, [
      el("div", {}, [
        el("span", { className: "micro", text: "Kernel" }),
        el("p", { className: "mono", text: "event bus · vfs · processes · intents · persistence" }),
      ]),
      el("div", {}, [
        el("span", { className: "micro", text: "Shell" }),
        el("p", { className: "mono", text: "stage · rail · context · intent bar · toasts" }),
      ]),
      el("div", {}, [
        el("span", { className: "micro", text: "Modules" }),
        el("p", { className: "mono", text: "notes · files · monitor · terminal · settings · lab" }),
      ]),
    ]),
    el("p", { className: "settings-hint", text: "Press ? anywhere outside a text field for the full keymap." }),
  );

  const updateWidgets = (): void => {
    ctx.setWidgets([
      { id: "theme", label: "Theme", value: kernel.settings.theme, tone: "accent" },
      { id: "accent", label: "Accent", value: kernel.settings.accent },
      { id: "density", label: "Density", value: kernel.settings.density },
      { id: "mode", label: "Mode", value: kernel.settings.mode, tone: "accent" },
      {
        id: "motion",
        label: "Motion",
        value: kernel.settings.reduceMotion ? "reduced" : "full",
      },
    ]);
  };

  const offSettings = kernel.bus.on("settings:change", () => {
    sync();
    updateWidgets();
    renderStats();
  });
  const offProcess = kernel.bus.on("process:state", renderStats);

  sync();
  renderStats();
  updateWidgets();

  if (ctx.params.section === "reset") {
    requestAnimationFrame(() => resetSection.scrollIntoView({ block: "center" }));
  }

  return () => {
    if (resetTimer !== undefined) clearTimeout(resetTimer);
    if (importTimer !== undefined) clearTimeout(importTimer);
    offSettings();
    offProcess();
  };
}

function readTextFile(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
    reader.readAsText(file);
  });
}

export const module: AppModule = { mount };
