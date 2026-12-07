/**
 * The preset picker.
 *
 * Four workspaces, each one honest about what it writes and what it assumes. The
 * dialog is the whole point of the feature: a preset is a room you move into, so
 * you get to read the floor plan — exact paths, which ones already exist, which
 * capabilities it leans on — before anything is written.
 *
 * The floor plan is read from the preset itself, not from a description of it, so
 * the card cannot claim a file the preset does not write.
 *
 * Lazy, like every other overlay: nothing here is needed for the first paint.
 */
import type { Kernel } from "@/kernel/kernel";
import {
  isPresetId,
  loadAllPresets,
  loadPreset,
  type Preset,
  type PresetAssumption,
} from "@/kernel/presets";
import { el, clear } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";
import { applyPresetInto } from "./preset-apply";
import "./presets.css";

const DIALOG_CLASS = "presets-dialog";

function assumptionLabel(assumption: PresetAssumption): string {
  if (assumption === "mount") return t("Reads a folder you mounted");
  if (assumption === "bridge") return t("Uses the local bridge, if you started one");
  return t("Expects a terminal for real commands");
}

/** One card: the promise, the floor plan, the button. */
function presetCard(kernel: Kernel, preset: Preset, expanded: boolean): HTMLElement {
  const paths = el("div", { className: "preset-paths" });
  const card = el("article", {
    className: "preset-card",
    attrs: { "data-preset": preset.id, "aria-labelledby": `preset-${preset.id}-title` },
  });

  const renderPaths = (): void => {
    clear(paths);
    const existing = preset.files.filter((file) => kernel.fs.exists(file.path));
    for (const file of preset.files) {
      const kept = existing.includes(file);
      paths.append(
        el("div", { className: "preset-path" }, [
          el("span", { className: "preset-path-name mono", text: file.path }),
          el("span", {
            className: kept ? "preset-path-state preset-path-kept" : "preset-path-state",
            text: kept ? t("already here") : t("new file"),
          }),
        ]),
      );
    }
    for (const lens of preset.lenses ?? []) {
      paths.append(
        el("div", { className: "preset-path preset-path-derived" }, [
          el("span", { className: "preset-path-state mono", text: lens.query }),
          el("span", { className: "preset-path-state", text: t("one pinned query") }),
        ]),
      );
    }
    for (const rule of preset.rules ?? []) {
      paths.append(
        el("div", { className: "preset-path preset-path-derived" }, [
          el("span", { className: "preset-path-state", text: rule.name }),
          el("span", { className: "preset-path-state", text: t("one quiet rule") }),
        ]),
      );
    }
    if (existing.length > 0) {
      paths.append(
        el("p", {
          className: "preset-paths-note",
          text: t("Files that already exist are kept, never replaced."),
        }),
      );
    }
  };

  const toggle = el("button", {
    className: "preset-toggle",
    text: t("Review what it writes"),
    attrs: { type: "button", "aria-expanded": String(expanded) },
  });
  paths.hidden = !expanded;

  const apply = el("button", {
    className: "btn preset-apply",
    text: t("Apply preset"),
    attrs: { type: "button", "data-role": "preset-apply" },
  });

  toggle.addEventListener("click", () => {
    const next = paths.hidden;
    paths.hidden = !next;
    toggle.setAttribute("aria-expanded", String(next));
    toggle.textContent = next ? t("Hide the file list") : t("Review what it writes");
    if (next) renderPaths();
  });

  apply.addEventListener("click", () => {
    apply.disabled = true;
    apply.textContent = t("Applying…");
    try {
      applyPresetInto(kernel, preset);
      closeModal(card.closest("dialog") as HTMLDialogElement);
    } finally {
      apply.disabled = false;
      apply.textContent = t("Apply preset");
    }
  });

  card.append(
    el("header", { className: "preset-head" }, [
      el("span", { className: "preset-glyph", html: icon(preset.glyph, 18) }),
      el("div", { className: "preset-heading" }, [
        el("h3", {
          className: "preset-title",
          attrs: { id: `preset-${preset.id}-title` },
          text: t(preset.title),
        }),
        el("p", { className: "preset-summary", text: t(preset.summary) }),
      ]),
    ]),
    el("p", { className: "preset-first mono", text: t(preset.firstMove) }),
    el("div", { className: "preset-meta mono" }, [
      el("span", { text: t("{count} files", { count: preset.files.length }) }),
      el("span", { text: t("{count} lenses", { count: preset.lenses?.length ?? 0 }) }),
      (preset.rules?.length ?? 0) > 0
        ? el("span", { text: t("{count} rule", { count: preset.rules?.length ?? 0 }) })
        : el("span", { text: t("no rules") }),
    ]),
    preset.assumes.length > 0
      ? el(
          "ul",
          { className: "preset-assumes" },
          preset.assumes.map((assumption) => el("li", { text: assumptionLabel(assumption) })),
        )
      : el("p", {
          className: "preset-assumes-none",
          text: t("Self-contained: files, lenses and nothing else."),
        }),
    toggle,
    paths,
    el("div", { className: "preset-actions" }, [apply]),
  );

  if (expanded) renderPaths();
  return card;
}

export function openPresets(kernel: Kernel, options: { focus?: string } = {}): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);
  const focused = options.focus?.trim().toLowerCase();
  const focusId = focused && isPresetId(focused) ? focused : undefined;

  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close presets") },
  });

  const body = el("div", { className: "presets-body" }, [
    el("p", { className: "presets-loading", text: t("Loading presets…") }),
  ]);

  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "presets-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Workspaces") }),
        el("h2", { className: "presets-title", text: t("Start from a preset") }),
        el("p", {
          className: "presets-lede",
          text: t(
            "A preset is content, not code: it writes files you can read, pins one or two queries and admits what it assumes. Your workspace keeps everything already in it.",
          ),
        }),
      ]),
      closeBtn,
    ]),
    body,
    el("footer", { className: "presets-foot" }, [
      el("span", {
        className: "presets-hint",
        text: t("You can apply more than one. Nothing is deleted, nothing is overwritten."),
      }),
    ]),
  ]);

  const close = (): void => closeModal(dialog);
  closeBtn.addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  closeBtn.focus();

  void loadAllPresets()
    .then((presets) => {
      clear(body);
      for (const preset of presets) {
        body.append(presetCard(kernel, preset, preset.id === focusId));
      }
      // The bar can be typed in while the chunks fly: re-assert focus once the
      // review of a focused card has rendered.
      if (focusId) body.querySelector<HTMLElement>(".preset-card")?.focus();
    })
    .catch((error: unknown) => {
      // A lazy chunk can disappear: after a deploy, a service worker may still
      // serve the previous index while the old chunk is gone from the branch.
      // Without this the dialog would sit on "Loading presets…" forever, which
      // is indistinguishable from a broken feature.
      clear(body);
      body.append(
        el("div", { className: "presets-failed" }, [
          el("p", { className: "presets-failed-title", text: t("The presets could not be loaded.") }),
          el("p", {
            className: "presets-failed-hint",
            text: t("This usually means the app updated in another tab. Reload to pick up the new version."),
          }),
          el("p", { className: "presets-failed-detail mono", text: String((error as Error)?.message ?? error) }),
          (() => {
            const button = el("button", {
              className: "btn",
              text: t("Reload"),
              attrs: { type: "button", "data-role": "presets-reload" },
            });
            button.addEventListener("click", () => window.location.reload());
            return button;
          })(),
        ]),
      );
    });
}

/** Re-exported for the first screen, which applies a preset it just listed. */
export { loadPreset };
