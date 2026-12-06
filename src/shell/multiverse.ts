/**
 * The multiverse dialog: compare a branch with the one you are on, and take what
 * you want from it — file by file, never a deletion.
 */
import type { Kernel } from "@/kernel/kernel";
import { adoptFromBranch, compareBranches, type BranchComparison } from "@/kernel/multiverse";
import { el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { formatBytes } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./multiverse.css";

const DIALOG_CLASS = "multiverse-dialog";

export function openMultiverse(kernel: Kernel, requested = ""): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);

  const branches = kernel.history.branchesSummary();
  const active = branches.find((branch) => branch.active);
  // Nothing to compare against: say so instead of showing an empty table.
  if (branches.length < 2 || !active) {
    kernel.notify(
      t("Only one timeline exists. Fork one (or backfill a rule) to compare."),
      "info",
    );
    return;
  }

  const select = el("select", { className: "input multiverse-select", attrs: { "aria-label": t("Branch"), "data-role": "multiverse-source" } });
  for (const branch of branches) {
    if (branch.active) continue;
    const option = el("option", { text: branch.name });
    option.value = branch.id;
    select.append(option);
  }
  const wanted = branches.find(
    (branch) => !branch.active && branch.name.toLowerCase().includes(requested.trim().toLowerCase()),
  );
  if (wanted) select.value = wanted.id;

  const summary = el("div", { className: "multiverse-summary" });
  const rows = el("div", { className: "multiverse-rows" });
  const adoptAll = el("button", {
    className: "btn btn--sm btn--primary",
    html: `${icon("save", 12)}<span>${t("Adopt everything")}</span>`,
    attrs: { type: "button", "data-role": "multiverse-adopt-all" },
  });
  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close") },
  });

  let comparison: BranchComparison | null = null;

  const adopt = (paths: string[]): void => {
    if (!comparison) return;
    const result = adoptFromBranch(kernel, comparison.source.id, paths);
    kernel.notify(
      result.ok
        ? t("Adopted {count} file(s) from “{branch}”.", { count: result.written, branch: comparison.source.name })
        : (result.error ?? t("Could not adopt.")),
      result.ok ? "success" : "warn",
    );
    render();
  };

  const row = (entry: NonNullable<BranchComparison["entries"]>[number]): HTMLElement => {
    const button = el("button", {
      className: "btn btn--sm",
      text: t("Adopt"),
      attrs: { type: "button", "data-role": "multiverse-adopt", "data-path": entry.path },
    });
    button.addEventListener("click", () => adopt([entry.path]));
    return el("div", { className: "multiverse-row", dataset: { status: entry.status } }, [
      el("span", { className: "multiverse-status mono", text: entry.status }),
      el("span", { className: "multiverse-path mono truncate", text: entry.path, attrs: { title: entry.path } }),
      el("span", {
        className: "multiverse-size mono",
        text:
          entry.status === "removed"
            ? `→ ${formatBytes(entry.targetBytes)}`
            : `${formatBytes(entry.sourceBytes)}${entry.status === "changed" ? ` → ${formatBytes(entry.targetBytes)}` : ""}`,
      }),
      entry.status === "removed" ? el("span", { className: "multiverse-note faint", text: t("left alone") }) : button,
    ]);
  };

  const render = (): void => {
    comparison = compareBranches(kernel, select.value);
    summary.replaceChildren();
    rows.replaceChildren();
    if (!comparison) return;
    const stat = (label: string, value: string): HTMLElement =>
      el("div", { className: "multiverse-stat" }, [
        el("span", { className: "multiverse-value mono", text: value }),
        el("span", { className: "multiverse-label micro", text: label }),
      ]);
    summary.append(
      stat(t("Added"), String(comparison.added)),
      stat(t("Changed"), String(comparison.changed)),
      stat(t("Missing here"), String(comparison.removed)),
    );
    if (comparison.entries.length === 0) {
      rows.append(el("p", { className: "multiverse-empty faint", text: t("The two branches hold the same files.") }));
      adoptAll.hidden = true;
      return;
    }
    adoptAll.hidden = comparison.added + comparison.changed === 0;
    for (const entry of comparison.entries) rows.append(row(entry));
  };

  select.addEventListener("change", render);
  adoptAll.addEventListener("click", () => {
    if (!comparison) return;
    adopt(
      comparison.entries
        .filter((entry) => entry.status !== "removed")
        .map((entry) => entry.path),
    );
  });
  closeBtn.addEventListener("click", () => closeModal(dialog));
  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "multiverse-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Multiverse") }),
        el("h2", { className: "multiverse-title", text: t("Two timelines, compared") }),
        el("p", {
          className: "multiverse-lede",
          text: t("Pick a branch, see what differs from this one, and take what you want. Nothing is deleted."),
        }),
      ]),
      el("div", { className: "multiverse-tools" }, [select, closeBtn]),
    ]),
    el("div", { className: "multiverse-body" }, [summary, rows]),
    el("footer", { className: "multiverse-foot" }, [adoptAll]),
  ]);
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  render();
  void setText;
}
