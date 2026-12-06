import type { Kernel } from "@/kernel/kernel";
import type { HistorySummary } from "@/shared/types";
import { formatClock } from "@/shared/util";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";

const DIALOG_CLASS = "timeline-dialog";

/**
 * State timeline. Entries are diff-based kernel snapshots; restore is instant
 * and one click away. Opening the panel first flushes any debounced edit.
 */
export function openTimeline(kernel: Kernel): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);
  kernel.history.flush();

  const listEl = el("div", { className: "timeline-list", attrs: { role: "list" } });
  const statusEl = el("span", { className: "timeline-status mono" });
  const backBtn = el("button", {
    className: "btn btn--sm",
    html: `${icon("chevron-left", 13)}<span>${t("Back")}</span>`,
    attrs: { type: "button" },
  });
  const forwardBtn = el("button", {
    className: "btn btn--sm",
    html: `<span>${t("Forward")}</span>${icon("chevron-right", 13)}`,
    attrs: { type: "button" },
  });
  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close timeline") },
  });

  const restore = (index: number): void => {
    const { cursor, entries } = kernel.history.timeline();
    if (index === cursor) return;
    const ok = kernel.history.restore(index);
    if (!ok) {
      kernel.notify(t("That state is no longer reachable."), "warn");
      return;
    }
    kernel.notify(t("Restored: {label}", { label: entries[index]?.label ?? t("state") }), "success");
  };

  const render = (): void => {
    const { entries, cursor } = kernel.history.timeline();
    listEl.replaceChildren();
    statusEl.textContent = `${cursor + 1} / ${entries.length}`;
    backBtn.disabled = !kernel.history.canUndo;
    forwardBtn.disabled = !kernel.history.canRedo;

    entries.forEach((entry, index) => {
      const row = el(
        "button",
        {
          className: "timeline-row",
          attrs: {
            type: "button",
            role: "listitem",
            "aria-current": index === cursor ? "true" : null,
            "aria-label": `${formatClock(new Date(entry.at))} ${entry.label}`,
          },
          dataset: { current: String(index === cursor), future: String(index > cursor) },
        },
        [
          el("span", { className: "timeline-marker", attrs: { "aria-hidden": "true" } }),
          el("span", { className: "timeline-time mono", text: formatClock(new Date(entry.at)) }),
          el("span", { className: "timeline-label truncate", text: entry.label }),
          index === cursor
            ? el("span", { className: "timeline-now micro", text: t("now") })
            : el("span", { className: "timeline-kind micro", text: entry.kind }),
        ],
      );
      row.addEventListener("click", () => restore(index));
      listEl.append(row);
    });
  };

  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "timeline-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Workspace") }),
        el("h2", { className: "timeline-title", text: t("Time travel") }),
        el("p", {
          className: "timeline-lede",
          text: t("Every entry is a diff of the virtual filesystem and appearance. Restore any state without reloading."),
        }),
      ]),
      closeBtn,
    ]),
    el("div", { className: "timeline-body" }, [listEl]),
    el("footer", { className: "timeline-foot" }, [
      statusEl,
      el("span", { className: "timeline-hint", text: t("Older states stay above. New edits branch from the present.") }),
      el("span", { className: "spacer" }),
      backBtn,
      forwardBtn,
      el("button", { className: "btn btn--sm", text: t("Done"), attrs: { type: "button" } }),
    ]),
  ]);

  const close = (): void => closeModal(dialog);
  closeBtn.addEventListener("click", close);
  const done = dialog.querySelector<HTMLButtonElement>(".timeline-foot .btn:last-child");
  done?.addEventListener("click", close);
  backBtn.addEventListener("click", () => {
    const { cursor } = kernel.history.timeline();
    restore(cursor - 1);
  });
  forwardBtn.addEventListener("click", () => {
    const { cursor } = kernel.history.timeline();
    restore(cursor + 1);
  });

  const off = kernel.bus.on("history:change", render);
  dialog.addEventListener("close", () => {
    off();
    dialog.remove();
  });

  render();
  document.body.append(dialog);
  openModal(dialog);
  closeBtn.focus();
}

export function timelineSummary(entries: HistorySummary[], cursor: number): string {
  const current = entries[cursor];
  return current ? `${current.label} (${formatClock(new Date(current.at))})` : t("No state");
}
