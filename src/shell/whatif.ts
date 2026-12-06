/**
 * "What would this rule have done?"
 *
 * The dialog that makes automation checkable before it is trusted: pick a rule,
 * replay the timeline, read the verdict — how many writes, into what, and how
 * many of them were the same write repeated.
 */
import type { Kernel } from "@/kernel/kernel";
import type { Rule } from "@/kernel/rules";
import type { RetroReport } from "@/kernel/retro";
import { dryRunRule } from "@/kernel/retro";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { formatRelative } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./whatif.css";

const DIALOG_CLASS = "whatif-dialog";
const MAX_ROWS = 40;

export function openWhatIf(kernel: Kernel, requested = ""): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);

  const rules = kernel.rules.list();
  const summary = el("div", { className: "whatif-summary" });
  const risksEl = el("ul", { className: "whatif-risks" });
  const rowsEl = el("div", { className: "whatif-rows" });
  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close") },
  });

  const select = el("select", { className: "input whatif-select", attrs: { "aria-label": t("Rule"), "data-role": "whatif-rule" } });
  for (const rule of rules) {
    const option = el("option", { text: rule.name });
    option.value = rule.id;
    select.append(option);
  }
  const wanted = rules.find((rule) => rule.name.toLowerCase().includes(requested.trim().toLowerCase()));
  if (wanted) select.value = wanted.id;

  const enableBtn = el("button", {
    className: "btn btn--sm",
    attrs: { type: "button", "data-role": "whatif-enable" },
  });
  const backfillBtn = el("button", {
    className: "btn btn--sm btn--primary",
    html: `${icon("layers", 12)}<span>${t("Backfill into a branch")}</span>`,
    attrs: {
      type: "button",
      "data-role": "whatif-backfill",
      title: t("Write what the rule would have done, on a new branch, skipping duplicates"),
    },
  });

  const render = (rule: Rule | undefined): void => {
    clear(summary);
    clear(risksEl);
    clear(rowsEl);
    if (!rule) {
      summary.append(el("p", { className: "whatif-empty faint", text: t("No rules yet. Create one in the pipeboard.") }));
      enableBtn.hidden = true;
      return;
    }
    const report: RetroReport = dryRunRule(rule, kernel.history.changes());
    const riskOf = report.duplicates > 0 ? "warn" : "ok";

    summary.append(
      stat(t("States replayed"), String(report.states)),
      stat(t("File changes"), String(report.considered)),
      stat(t("Would match"), String(report.matches.length)),
      stat(t("Would write"), String(report.wouldWrite)),
      stat(t("Duplicates"), String(report.duplicates), riskOf),
    );

    for (const risk of report.risks) risksEl.append(el("li", { text: risk }));

    for (const match of report.matches.slice(0, MAX_ROWS)) {
      rowsEl.append(
        el("div", { className: "whatif-row", dataset: { duplicate: String(match.duplicateOf !== null) } }, [
          el("span", { className: "whatif-time mono", text: formatRelative(match.at) }),
          el("span", { className: "whatif-path mono truncate", text: `${match.path}`, attrs: { title: match.label } }),
          el("span", { className: "whatif-evidence mono truncate", text: match.evidence }),
          el("span", { className: "whatif-payload mono truncate", text: match.payload }),
        ]),
      );
    }
    if (report.matches.length > MAX_ROWS) {
      rowsEl.append(
        el("p", { className: "whatif-more faint", text: t("+{count} more", { count: report.matches.length - MAX_ROWS }) }),
      );
    }

    enableBtn.hidden = false;
    setText(enableBtn, rule.enabled ? t("Disable this rule") : t("Enable this rule"));
    enableBtn.dataset.rule = rule.id;

    // The verdict becomes an action, on a branch, only when there is something
    // to write and no duplicate in the way.
    const writable = report.matches.filter((match) => match.duplicateOf === null).length;
    backfillBtn.hidden = writable === 0;
    backfillBtn.dataset.rule = rule.id;
    setText(backfillBtn, t("Backfill {count} into a branch", { count: writable }));
  };

  const stat = (label: string, value: string, tone = "plain"): HTMLElement =>
    el("div", { className: "whatif-stat", dataset: { tone } }, [
      el("span", { className: "whatif-value mono", text: value }),
      el("span", { className: "whatif-label micro", text: label }),
    ]);

  backfillBtn.addEventListener("click", () => {
    const ruleId = backfillBtn.dataset.rule ?? "";
    void (async () => {
      const { applyBackfill } = await import("@/kernel/backfill");
      const result = applyBackfill(kernel, ruleId);
      if (!result.ok) {
        kernel.notify(result.error ?? t("Backfill did not run."), "warn");
        return;
      }
      kernel.notify(
        t("Backfilled {written} write(s) into “{branch}”. The main branch is untouched.", {
          written: result.written ?? 0,
          branch: result.branch ?? "",
        }),
        "success",
      );
      closeModal(dialog);
      dialog.remove();
    })();
  });

  select.addEventListener("change", () => {
    render(kernel.rules.get(select.value));
  });
  enableBtn.addEventListener("click", () => {
    const rule = kernel.rules.get(enableBtn.dataset.rule ?? "");
    if (!rule) return;
    // Read the intent before flipping: `setEnabled` mutates the same object, so
    // checking `rule.enabled` afterwards reports the opposite of what happened.
    const next = !rule.enabled;
    kernel.rules.setEnabled(rule.id, next);
    kernel.notify(
      next ? t("Rule enabled: {name}", { name: rule.name }) : t("Rule disabled: {name}", { name: rule.name }),
      "success",
    );
    render(kernel.rules.get(rule.id));
  });

  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "whatif-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Retroactive") }),
        el("h2", { className: "whatif-title", text: t("What would this rule have done?") }),
        el("p", {
          className: "whatif-lede",
          text: t("Replays the timeline through the rule. Nothing is written — this is the verdict, not the action."),
        }),
      ]),
      el("div", { className: "whatif-tools" }, [select, closeBtn]),
    ]),
    el("div", { className: "whatif-body" }, [summary, risksEl, rowsEl]),
    el("footer", { className: "whatif-foot" }, [backfillBtn, enableBtn]),
  ]);

  closeBtn.addEventListener("click", () => closeModal(dialog));
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  render(rules.find((rule) => rule.id === select.value));
}
