/**
 * "Why did this change?"
 *
 * The kernel already knows: every write carries a cause. This panel is the
 * surface for it — the answer to a question no desktop answers at the app level.
 */
import type { Kernel } from "@/kernel/kernel";
import { causeLabel, type AuditEntry } from "@/kernel/audit";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { formatClock, formatRelative } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./audit-panel.css";

const DIALOG_CLASS = "audit-dialog";

export function openAudit(kernel: Kernel, initialFilter = ""): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);

  const filter = el("input", {
    className: "input audit-filter mono",
    attrs: {
      type: "search",
      spellcheck: "false",
      placeholder: t("Filter by path…"),
      "aria-label": t("Filter by path"),
      "data-role": "audit-filter",
    },
  });
  filter.value = initialFilter;

  const list = el("div", { className: "audit-list", attrs: { role: "list" } });
  const count = el("span", { className: "audit-count mono" });
  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close") },
  });

  const render = (): void => {
    clear(list);
    const entries = kernel.audit.recent(60, filter.value);
    setText(count, t("{count} write(s)", { count: entries.length }));
    if (entries.length === 0) {
      list.append(el("p", { className: "audit-empty faint", text: t("Nothing recorded yet.") }));
      return;
    }
    for (const entry of entries) {
      list.append(row(entry));
    }
  };

  /** The chain, as a breadcrumb: this write ← what caused it ← what caused that. */
  const chainFor = (entry: AuditEntry): HTMLElement | null => {
    const ancestors = kernel.audit.ancestors(entry.id);
    if (ancestors.length === 0) return null;
    const chain = el("div", { className: "audit-chain", attrs: { "data-role": "audit-chain" } });
    for (const ancestor of ancestors) {
      chain.append(
        el("span", { className: "audit-chain-step truncate", text: `${causeLabel(ancestor.cause)} · ${ancestor.path}` }),
      );
    }
    return chain;
  };

  const isolate = (entry: AuditEntry): HTMLElement | null => {
    if (entry.cause.source !== "rule" || !entry.cause.name) return null;
    const rule = kernel.rules.list().find((candidate) => candidate.name === entry.cause.name);
    if (!rule?.enabled) return null;
    const button = el("button", {
      className: "audit-isolate mono",
      text: t("isolate"),
      attrs: {
        type: "button",
        "data-role": "audit-isolate",
        title: t("Disable the rule that caused this, without touching the writes it already made"),
      },
    });
    button.addEventListener("click", () => {
      kernel.rules.setEnabled(rule.id, false);
      kernel.notify(t("Isolated: rule {name} is now disabled.", { name: rule.name }), "success");
      render();
    });
    return button;
  };

  const row = (entry: AuditEntry): HTMLElement => {
    const node = el("div", { className: "audit-row", dataset: { source: entry.cause.source } }, [
      el("span", { className: "audit-time mono", text: formatClock(new Date(entry.at)) }),
      el("span", { className: "audit-kind mono", text: entry.kind }),
      el("span", {
        className: "audit-path mono truncate",
        text: entry.path,
        attrs: { title: `${entry.path} · ${formatRelative(entry.at)}` },
      }),
      el("span", { className: "audit-cause", text: causeLabel(entry.cause) }),
      el("span", { className: "audit-bytes mono", text: `${entry.bytes} B` }),
    ]);
    const open = el("button", {
      className: "icon-btn",
      html: icon("external", 12),
      attrs: { type: "button", "aria-label": t("Open {path}", { path: entry.path }) },
    });
    open.addEventListener("click", () => {
      if (/\.(md|markdown|txt)$/i.test(entry.path)) kernel.launch("notes", { path: entry.path });
      else kernel.launch("files", { path: entry.path });
    });
    const isolateButton = isolate(entry);
    if (isolateButton) node.append(isolateButton);
    node.append(open);
    const chain = chainFor(entry);
    const wrapper = el("div", { className: "audit-entry" }, [node]);
    if (chain) wrapper.append(chain);
    return wrapper;
  };

  filter.addEventListener("input", render);

  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "audit-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Provenance") }),
        el("h2", { className: "audit-title", text: t("Why it changed") }),
        el("p", {
          className: "audit-lede",
          text: t("Every write in this workspace, with the rule, session or person responsible for it."),
        }),
      ]),
      el("div", { className: "audit-head-tools" }, [count, closeBtn]),
    ]),
    el("div", { className: "audit-body" }, [filter, list]),
  ]);

  closeBtn.addEventListener("click", () => closeModal(dialog));
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  render();
  filter.focus();
}
