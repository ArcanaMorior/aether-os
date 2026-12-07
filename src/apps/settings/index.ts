import type { AppContext, AppModule } from "@/kernel/apps";
import type { Accent, Density, ThemeMode, WorkspaceMode } from "@/shared/types";
import { applyThemePack, getSavedThemePack, saveThemePack, THEME_PACKS } from "@/design/theme";
import { clear, el, setIconLabel } from "@/design/dom";
import { icon } from "@/design/icons";
import { canInstall, isStandalone, promptInstall } from "@/design/pwa";
import { AETHER_VERSION } from "@/kernel/kernel";
import { formatBytes, formatDuration } from "@/shared/util";
import "./settings.css";
import {
  getLocale,
  getLocaleSetting,
  LOCALE_OPTIONS,
  setLocaleSetting,
  t,
  type LocaleSetting,
} from "@/shared/i18n";

const THEMES: Array<{ id: ThemeMode; label: string }> = [
  { id: "system", label: t("System") },
  { id: "dark", label: t("Dark") },
  { id: "light", label: t("Light") },
];

const ACCENTS: Array<{ id: Accent; label: string }> = [
  { id: "signal", label: t("Signal") },
  { id: "cobalt", label: t("Cobalt") },
  { id: "moss", label: t("Moss") },
  { id: "amber", label: t("Amber") },
];

const DENSITIES: Array<{ id: Density; label: string }> = [
  { id: "comfortable", label: t("Comfortable") },
  { id: "compact", label: t("Compact") },
];

const MODES: Array<{ id: WorkspaceMode; label: string }> = [
  { id: "deep", label: t("Deep work") },
  { id: "command", label: t("Command / Lab") },
  { id: "canvas", label: t("Canvas") },
];

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  let resetArmed = false;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingImport: { name: string; text: string } | null = null;
  let importTimer: ReturnType<typeof setTimeout> | undefined;

  const themeGroup = el("div", { className: "segmented", attrs: { role: "group", "aria-label": t("Theme") } });
  const densityGroup = el("div", {
    className: "segmented",
    attrs: { role: "group", "aria-label": t("Density") },
  });
  const accentGrid = el("div", { className: "accent-grid", attrs: { role: "group", "aria-label": t("Accent") } });
  const modeGroup = el("div", { className: "segmented", attrs: { role: "group", "aria-label": t("Workspace mode") } });
  const packGrid = el("div", { className: "theme-pack-grid", attrs: { role: "group", "aria-label": t("Theme pack") } });
  const languageGroup = el("div", {
    className: "segmented",
    attrs: { role: "group", "aria-label": t("Language") },
  });
  const languageButtons = new Map<LocaleSetting, HTMLButtonElement>();
  for (const option of LOCALE_OPTIONS) {
    const button = el("button", {
      className: "segment",
      attrs: { type: "button" },
      dataset: { option: option.id },
      text: t(option.label),
    });
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (getLocaleSetting() === option.id) return;
      const before = getLocale();
      setLocaleSetting(option.id);
      if (getLocale() !== before) {
        // Labels are built once at boot; a reload re-renders every module.
        window.location.reload();
        return;
      }
      kernel.notify(t("Language set to {name}.", { name: t(option.label) }), "success");
      syncLanguage();
    });
    languageButtons.set(option.id, button);
    languageGroup.append(button);
  }
  const syncLanguage = (): void => {
    const active = getLocaleSetting();
    for (const [id, button] of languageButtons) {
      button.setAttribute("aria-pressed", String(active === id));
      button.dataset.active = String(active === id);
    }
  };
  syncLanguage();
  const packButtons = new Map<string, HTMLButtonElement>();
  let activePack = getSavedThemePack();
  const motionSwitch = el("button", {
    className: "switch",
    attrs: { type: "button", role: "switch", "aria-checked": "false", "aria-label": t("Reduce motion") },
  }, [el("span", { className: "switch-knob" })]);
  const statsEl = el("dl", { className: "settings-stats" });
  const resetBtn = el("button", {
    className: "btn",
    html: `${icon("trash", 14)}<span>${t("Reset workspace…")}</span>`,
    attrs: { type: "button" },
  });
  const exportBtn = el("button", {
    className: "btn",
    html: `${icon("download", 14)}<span>${t("Export JSON")}</span>`,
    attrs: { type: "button" },
  });
  const importBtn = el("button", {
    className: "btn",
    html: `${icon("upload", 14)}<span>${t("Import JSON…")}</span>`,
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
      attrs: { type: "button", "aria-label": t("{name} accent", { name: accent.label }) },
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
        el("span", { className: "theme-pack-description", text: t(pack.description) }),
      ]),
      el("span", { className: "accent-check", html: icon("check", 13) }),
    ]);
    button.setAttribute("aria-pressed", "false");
    button.setAttribute(
      "aria-label",
      t("{name} theme pack. {description}", {
        name: pack.label,
        description: t(pack.description),
      }),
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
    setIconLabel(importBtn, icon("upload", 14), t("Import JSON…"));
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
      importStatus.textContent = t("Import failed: {error}", { error: result.error });
      kernel.notify(t("Import failed: {error}", { error: result.error }), "error");
    }
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      importStatus.textContent = "That file is larger than the 5 MB import limit.";
      kernel.notify(t("Import failed: file is larger than 5 MB."), "error");
      return;
    }
    try {
      const text = await readTextFile(file);
      pendingImport = { name: file.name, text };
      importBtn.dataset.variant = "danger";
      setIconLabel(importBtn, icon("alert", 14), t("Replace with {name}?", { name: file.name }));
      importStatus.textContent =
        "Click again to replace the current workspace. Export a backup first if it matters.";
      if (importTimer !== undefined) clearTimeout(importTimer);
      importTimer = setTimeout(clearPendingImport, 7000);
    } catch {
      importStatus.textContent = "Could not read that file.";
      kernel.notify(t("Import failed: the file could not be read."), "error");
    }
  });

  resetBtn.addEventListener("click", () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.dataset.variant = "danger";
      setIconLabel(resetBtn, icon("alert", 14), t("Confirm reset: erase everything"));
      if (resetTimer !== undefined) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.removeAttribute("data-variant");
        setIconLabel(resetBtn, icon("trash", 14), t("Reset workspace…"));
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
      ctx.notify(t("Workspace exported as JSON."), "success");
    } catch (error) {
      ctx.notify(t("Export failed: {error}", { error: (error as Error).message }), "error");
    }
  });

  resetSection.append(
    el("div", { className: "settings-card-head" }, [
      el("span", { className: "micro", text: t("Data & danger zone") }),
    ]),
    el("p", {
      className: "settings-copy",
      text: t("Export a JSON backup, or import one. Import replaces the whole virtual file system and the session; it asks for a second click and never accepts a malformed or oversized file."),
    }),
    el("div", { className: "settings-actions" }, [exportBtn, importBtn, fileInput]),
    importStatus,
    el("p", {
      className: "settings-copy",
      text: t("Reset replaces the entire virtual file system with the seed content and restores default appearance. It cannot be undone; export first if the workspace matters."),
    }),
    el("div", { className: "settings-actions" }, [resetBtn]),
  );

  /**
   * Install, where a person looks for it. The intent bar has had an `install`
   * command since the first service worker, but a verb you have to know is not
   * discoverable — and every string here was already translated, so this appears
   * in all seven languages without touching a dictionary.
   */
  const installed = isStandalone();
  const installBtn = el("button", {
    className: "btn btn--sm",
    text: installed ? t("AETHER is installed.") : t("Install AETHER as an app"),
    attrs: { type: "button", disabled: installed },
  });
  installBtn.addEventListener("click", () => {
    if (isStandalone()) {
      ctx.notify(t("AETHER is already installed."), "info");
      return;
    }
    if (!canInstall()) {
      ctx.notify(t("Use your browser's Install menu to add AETHER to this device."), "info");
      return;
    }
    void promptInstall().then((result) => {
      if (result === "accepted") ctx.notify(t("AETHER is installed."), "success");
      if (result === "dismissed") ctx.notify(t("Install dismissed."), "info");
    });
  });
  const installCard = el("section", { className: "settings-card" }, [
    el("div", { className: "settings-card-head" }, [
      el("span", { className: "micro", text: t("Install") }),
    ]),
    el("div", { className: "settings-field" }, [
      el("div", { className: "settings-label" }, [
        el("span", { text: t("Install AETHER as an app") }),
        el("span", {
          className: "settings-field-hint",
          text: t("Add it to your dock or home screen and keep it offline"),
        }),
      ]),
      installBtn,
    ]),
  ]);

  const root = el("div", { className: "app settings-app" }, [
    el("div", { className: "settings-scroll" }, [
      el("header", { className: "settings-head" }, [
        el("span", { className: "micro", text: t("Config") }),
        el("h2", { className: "settings-heading", text: t("System settings") }),
        el("p", {
          className: "settings-lede",
          text: t("Appearance is a token layer, not a skin. Mode changes how the shell behaves; both apply instantly and persist locally."),
        }),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("Intent mode") }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Workspace posture") }),
            el("span", {
              className: "settings-field-hint",
              text: t("Deep work removes context and softens chrome; canvas maximises the stage; command keeps every instrument visible."),
            }),
          ]),
          modeGroup,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("Appearance") }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Theme") }),
            el("span", { className: "settings-field-hint", text: t("Follow the OS or pin a preference.") }),
          ]),
          themeGroup,
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Accent") }),
            el("span", { className: "settings-field-hint", text: t("Four calibrated signal colours.") }),
          ]),
          accentGrid,
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Density") }),
            el("span", { className: "settings-field-hint", text: t("Row height and control rhythm.") }),
          ]),
          densityGroup,
        ]),
        el("div", { className: "settings-field settings-field--row" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Reduce motion") }),
            el("span", {
              className: "settings-field-hint",
              text: t("Overrides transitions on top of the OS setting."),
            }),
          ]),
          motionSwitch,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("Theme pack") }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Palette overlay") }),
            el("span", {
              className: "settings-field-hint",
              text: t("Packs change neutrals only; accent and semantics stay token-driven."),
            }),
          ]),
          packGrid,
        ]),
      ]),
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("Workspace") }),
        ]),
        statsEl,
      ]),
      resetSection,
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("Language") }),
        ]),
        el("div", { className: "settings-field" }, [
          el("div", { className: "settings-label" }, [
            el("span", { text: t("Interface language") }),
            el("span", {
              className: "settings-field-hint",
              text: t(
                "Automatic follows the browser. Changing the effective language reloads the workspace; notes and files stay.",
              ),
            }),
          ]),
          languageGroup,
        ]),
      ]),
      installCard,
      el("section", { className: "settings-card" }, [
        el("div", { className: "settings-card-head" }, [
          el("span", { className: "micro", text: t("About") }),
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
      text: t("A spatial, intent-driven workspace built as an operating-system exercise. Zero runtime dependencies; the kernel, shell and modules are separated by contract."),
    }),
    el("div", { className: "settings-about-grid" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Kernel") }),
        el("p", { className: "mono", text: t("event bus · vfs · processes · intents · persistence") }),
      ]),
      el("div", {}, [
        el("span", { className: "micro", text: t("Shell") }),
        el("p", { className: "mono", text: t("stage · rail · context · intent bar · toasts") }),
      ]),
      el("div", {}, [
        el("span", { className: "micro", text: t("Modules") }),
        el("p", { className: "mono", text: t("notes · files · monitor · terminal · settings · lab") }),
      ]),
    ]),
    el("p", { className: "settings-hint", text: t("Press ? anywhere outside a text field for the full keymap.") }),
  );

  const updateWidgets = (): void => {
    ctx.setWidgets([
      { id: "theme", label: t("Theme"), value: kernel.settings.theme, tone: "accent" },
      { id: "accent", label: t("Accent"), value: kernel.settings.accent },
      { id: "density", label: t("Density"), value: kernel.settings.density },
      { id: "mode", label: t("Mode"), value: kernel.settings.mode, tone: "accent" },
      {
        id: "motion",
        label: t("Motion"),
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
