import type { Kernel } from "@/kernel/kernel";
import type { Settings } from "@/shared/types";
import { WORKSPACE_MODES } from "@/shared/types";
import { setIcon, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { applyThemePack, getSavedThemePack } from "@/design/theme";
import { t } from "@/shared/i18n";

export const MODE_LABELS: Record<Settings["mode"], string> = {
  deep: t("DEEP WORK"),
  command: t("COMMAND / LAB"),
  canvas: t("CANVAS"),
};

export const MODE_HINTS: Record<Settings["mode"], string> = {
  deep: t("Quiet chrome, maximum focus on the active module"),
  command: t("Dense workspace, telemetry and pipes within reach"),
  canvas: t("Wide stage, context rail folded away"),
};

export const MODE_ALIASES: Record<string, Settings["mode"]> = {
  deep: "deep",
  work: "deep",
  command: "command",
  lab: "command",
  canvas: "canvas",
  profondo: "deep",
  comando: "command",
  tavolo: "canvas",
};

export interface AppearanceViews {
  themeBtn: HTMLButtonElement;
  modeBtn: HTMLButtonElement;
  modeLabel: HTMLElement;
  stage: HTMLElement;
}

/**
 * Owns everything the shell paints onto `<html>`: theme, accent, density,
 * motion, workspace mode. The kernel owns the settings; this only applies them.
 */
export class Appearance {
  private lastMode: Settings["mode"] | null = null;

  constructor(
    private readonly kernel: Kernel,
    private readonly media: MediaQueryList,
    private readonly views: AppearanceViews,
    /** Re-reads the live pipe/history counts after a settings pass. */
    private readonly refreshCounts: () => void,
  ) {}

  resolvedTheme(): "dark" | "light" {
    const mode = this.kernel.settings.theme;
    if (mode === "dark" || mode === "light") return mode;
    return this.media.matches ? "dark" : "light";
  }

  applySettings(settings: Settings): void {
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
        root.removeAttribute("data-mode-shift");
      }, 260);
    }
    this.lastMode = settings.mode;
    this.views.modeBtn.dataset.mode = settings.mode;
    setText(this.views.modeLabel, MODE_LABELS[settings.mode]);
    this.views.modeBtn.setAttribute(
      "aria-label",
      t("Intent mode: {mode}. Switch mode.", { mode: MODE_LABELS[settings.mode] }),
    );
    this.views.modeBtn.title = t("Switch mode (Alt+M) — {mode}", { mode: MODE_LABELS[settings.mode] });
    this.refreshCounts();
    const background =
      getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() ||
      (resolved === "dark" ? "#0a0a0b" : "#f2efe7");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", background);

    const action = resolved === "dark" ? "light" : "dark";
    setIcon(this.views.themeBtn, icon(resolved === "dark" ? "sun" : "moon", 16));
    const actionLabel = t("Switch to {theme} theme", { theme: t(action) });
    this.views.themeBtn.title = actionLabel;
    this.views.themeBtn.setAttribute("aria-label", actionLabel);
    this.views.themeBtn.setAttribute("aria-pressed", String(resolved === "dark"));
  }

  toggleTheme(): void {
    const next = this.resolvedTheme() === "dark" ? "light" : "dark";
    this.kernel.setSettings({ theme: next });
    this.kernel.notify(t("Theme: {theme}", { theme: t(next) }), "success");
  }

  cycleMode(direction: 1 | -1 = 1): void {
    const order = WORKSPACE_MODES;
    const current = order.indexOf(this.kernel.settings.mode);
    const next = order[(current + direction + order.length) % order.length] ?? "deep";
    this.setMode(next);
  }

  setMode(mode: Settings["mode"]): void {
    if (this.kernel.settings.mode === mode) {
      this.kernel.notify(t("Already in {mode}.", { mode: MODE_LABELS[mode] }), "info");
      return;
    }
    this.kernel.setSettings({ mode });
    this.kernel.notify(t("Mode: {mode}", { mode: MODE_LABELS[mode] }), "success");
    this.views.stage.focus({ preventScroll: true });
  }
}
