import type { Kernel } from "@/kernel/kernel";
import type { IntentResult } from "@/kernel/intents";
import { parseQuery } from "@/kernel/query";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { formatCombo } from "@/kernel/shortcuts";
import type { KeyValueStore } from "@/shared/storage";
import { browserStore } from "@/shared/storage";
import { modLabel } from "@/shared/util";
import {
  forgetRecents,
  loadRecents,
  rememberIntent,
  type RecentIntent,
} from "./recents";

import { t } from "@/shared/i18n";

/** What the senses offer the bar: a guess, and a record of what actually ran. */
export interface BarSenses {
  /** What this hour usually means, or null when there is nothing confident. */
  forecast: () => { id: string; input: string } | null;
  /** Called after an intent runs, with the text that would replay it. */
  observe: (entry: { id: string; input: string; title: string }) => void;
}

type BarRow =
  | { kind: "result"; result: IntentResult }
  | { kind: "recent"; recent: RecentIntent }
  /** A prediction from the habit table, with the text it would replay. */
  | { kind: "forecast"; result: IntentResult; input: string };

/**
 * The five query fields, each one chip. Labels stay in plain words for the
 * translation; the token on the right is the syntax, verbatim, because that is
 * what the chip writes into the bar.
 */
const QUERY_CHIPS: ReadonlyArray<{ label: string; query: string }> = [
  { label: "Open tasks", query: "state:open" },
  { label: "With links", query: "has:link" },
  { label: "Last 7 days", query: "since:7d" },
  { label: "Under /notes", query: "path:/notes" },
  { label: "Tagged oggi", query: "tag:oggi" },
];

/**
 * The intent bar is the OS's primary control: a persistent input that expands
 * into ranked, grouped actions. It only ever re-renders its own result list.
 */
export class CommandBar {
  readonly element: HTMLElement;

  private readonly kernel: Kernel;
  private readonly store: KeyValueStore | null;
  private readonly input: HTMLInputElement;
  private readonly panelEl: HTMLElement;
  private readonly chipsEl: HTMLElement;
  private readonly resultsEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly markEl: HTMLElement;
  /** Set once by the senses chunk; null until then, and that is fine. */
  private senses: BarSenses | null = null;
  private rows: BarRow[] = [];
  private selectedIndex = 0;
  private open = false;
  private readonly detachPointer: () => void;

  constructor(kernel: Kernel) {
    this.kernel = kernel;
    this.store = browserStore();

    this.markEl = el("span", { className: "intent-mark", html: icon("command", 16) });
    this.input = el("input", {
      className: "intent-input",
      attrs: {
        type: "text",
        role: "combobox",
        "aria-expanded": "false",
        "aria-controls": "aether-intent-results",
        "aria-autocomplete": "list",
        "aria-label": t("Command and intent bar"),
        placeholder: t("Ask AETHER — open notes, theme light, find welcome…"),
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
      },
    });
    this.chipsEl = el("div", {
      className: "intent-chips",
      attrs: { role: "toolbar", "aria-label": t("Ask the workspace") },
    });
    this.chipsEl.hidden = true;
    this.resultsEl = el("div", {
      className: "intent-results",
      attrs: {
        id: "aether-intent-results",
        role: "listbox",
        "aria-label": t("Intent results"),
      },
    });
    this.resultsEl.hidden = true;
    this.statsEl = el("span", { className: "console-stats mono" });

    this.panelEl = el("div", { className: "intent-panel" }, [this.chipsEl, this.resultsEl]);
    this.panelEl.hidden = true;

    const intentShell = el("div", { className: "intent-shell" }, [
      el("div", { className: "intent-bar" }, [
        this.markEl,
        this.input,
        el("span", { className: "intent-mode micro", text: t("Intent") }),
        el("kbd", { className: "kbd intent-key", text: `${modLabel()}K` }),
      ]),
      this.panelEl,
    ]);

    this.element = el("footer", { className: "console", attrs: { "aria-label": t("Command bar") } }, [
      el("div", { className: "console-meta" }, [
        el("span", { className: "console-led", attrs: { "aria-hidden": "true" } }),
        el("span", { className: "micro", text: t("Kernel online") }),
        this.statsEl,
      ]),
      intentShell,
      el("div", { className: "console-keys" }, [
        el("span", { className: "console-hint" }, [
          el("kbd", { className: "kbd", text: `${modLabel()}K` }),
          el("span", { text: t("intent") }),
        ]),
        el("span", { className: "console-hint" }, [
          el("kbd", { className: "kbd", text: "?" }),
          el("span", { text: t("keys") }),
        ]),
      ]),
    ]);

    this.input.addEventListener("focus", () => this.render(true));
    this.input.addEventListener("input", () => this.render(true));
    this.input.addEventListener("keydown", (event) => this.onKeydown(event));
    this.resultsEl.addEventListener("mousedown", (event) => event.preventDefault());

    const handler = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return;
      if (!this.element.contains(event.target)) this.close();
    };
    document.addEventListener("pointerdown", handler, true);
    this.detachPointer = () => document.removeEventListener("pointerdown", handler, true);
  }

  setSenses(senses: BarSenses): void {
    this.senses = senses;
  }

  setStats(text: string): void {
    if (this.statsEl.textContent !== text) this.statsEl.textContent = text;
  }

  focus(): void {
    this.input.focus();
    this.input.select();
    this.render(true);
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!this.open) {
        this.render(true);
        return;
      }
      if (this.rows.length === 0) return;
      this.selectedIndex = (this.selectedIndex + 1) % this.rows.length;
      this.syncSelection();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!this.open) {
        this.render(true);
        return;
      }
      if (this.rows.length === 0) return;
      this.selectedIndex = (this.selectedIndex - 1 + this.rows.length) % this.rows.length;
      this.syncSelection();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!this.open) {
        this.render(true);
        return;
      }
      const row = this.rows[this.selectedIndex];
      if (row) this.choose(row);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (this.open) {
        this.close();
      } else {
        this.input.blur();
      }
    }
  }

  private render(resetSelection: boolean): void {
    const query = this.input.value;
    const isBlank = query.trim().length === 0;
    const recents = isBlank ? loadRecents(this.store) : [];
    const results = this.kernel.intents.search(query, 9);

    this.rows = [];
    if (resetSelection) this.selectedIndex = 0;
    this.resultsEl.replaceChildren();
    this.syncQueryChips(query);

    if (isBlank) {
      const habit = this.senses?.forecast() ?? null;
      if (habit) {
        const [match] = this.kernel.intents.search(habit.input, 1);
        // Only predict what can actually run: a stored id is not a promise.
        if (match) {
          this.appendGroup("Continue", [{ kind: "forecast", result: match, input: habit.input }]);
        }
      }
    }

    if (isBlank && recents.length > 0) {
      this.appendGroup(
        "Recent",
        recents.map((recent) => ({ kind: "recent", recent })),
        { label: t("clear"), run: () => { forgetRecents(this.store); this.render(true); } },
      );
      const known = new Set(recents.map((recent) => recent.id));
      this.appendResults(results, known);
    } else if (results.length === 0) {
      this.resultsEl.append(
        el("div", { className: "intent-empty" }, [
          el("span", { className: "micro", text: t("No intent") }),
          el("p", {
            text: t("Nothing matches “{query}”. Try “find welcome”, “new note Field log” or “theme light”.", {
              query: query.trim(),
            }),
          }),
        ]),
      );
      this.appendGroup(
        "Try",
        this.suggestions().map((result) => ({ kind: "result", result })),
      );
    } else {
      this.appendResults(results);
    }

    if (this.selectedIndex >= this.rows.length) {
      this.selectedIndex = Math.max(0, this.rows.length - 1);
    }

    this.resultsEl.append(
      el("div", { className: "intent-footnote" }, [
        el("span", { text: t("↑↓ navigate") }),
        el("span", { text: t("↵ run") }),
        el("span", { text: t("esc dismiss") }),
        el("span", { className: "spacer" }),
        el("span", { className: "mono", text: t("{count} results", { count: this.rows.length }) }),
      ]),
    );

    this.resultsEl.hidden = false;
    this.panelEl.hidden = false;
    this.open = true;
    this.input.setAttribute("aria-expanded", "true");
    this.syncSelection();
  }

  /**
   * Plain words on the left, real syntax on the right. A chip writes the query
   * into the bar instead of running it silently: the syntax is taught by being
   * used, which is the whole distance between a power and a feature.
   */
  private renderQueryChips(): void {
    if (this.chipsEl.childElementCount > 0) return;
    this.chipsEl.append(
      el("span", { className: "micro intent-chips-label", text: t("Ask") }),
    );
    for (const chip of QUERY_CHIPS) {
      const button = el(
        "button",
        {
          className: "intent-chip",
          attrs: {
            type: "button",
            "data-role": "query-chip",
            "data-query": chip.query,
            title: t("Writes {query} into the bar", { query: chip.query }),
          },
        },
        [
          el("span", { className: "intent-chip-label", text: t(chip.label) }),
          el("span", { className: "intent-chip-query mono", text: chip.query }),
        ],
      );
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => this.runChip(chip.query));
      this.chipsEl.append(button);
    }
  }

  /**
   * Chips belong to the query mode, not to the blank state: they stay while the
   * bar holds query terms, so `state:open` + `since:7d` can be composed, and they
   * get out of the way the moment the bar holds a sentence.
   */
  private syncQueryChips(query: string): void {
    const parsed = parseQuery(query);
    const inQueryMode = parsed.terms.length > 0 || (query.trim().length === 0 && parsed.free.length === 0);
    if (!inQueryMode) {
      this.chipsEl.hidden = true;
      return;
    }
    this.renderQueryChips();
    this.chipsEl.hidden = false;
  }

  /** Chips compose: `state:open` then `since:7d` is one question, not two. */
  private runChip(query: string): void {
    const current = this.input.value.trim();
    if (current.length === 0) this.input.value = query;
    else if (!current.includes(query)) this.input.value = `${current} ${query}`;
    this.input.focus();
    this.render(true);
  }

  private appendGroup(
    label: string,
    rows: BarRow[],
    action?: { label: string; run: () => void },
  ): void {
    if (rows.length === 0) return;
    const head = el("div", { className: "intent-group", attrs: { role: "presentation" } }, [
      el("span", { className: "micro", text: label }),
    ]);
    if (action) {
      const button = el("button", {
        className: "intent-group-action mono",
        attrs: { type: "button" },
        text: action.label,
      });
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", action.run);
      head.append(button);
    }
    this.resultsEl.append(head);
    for (const row of rows) {
      const index = this.rows.length;
      this.rows.push(row);
      this.resultsEl.append(this.renderRow(row, index));
    }
  }

  private appendResults(results: IntentResult[], skip?: Set<string>): void {
    let group = "";
    let bucket: BarRow[] = [];
    const flush = (): void => {
      if (bucket.length > 0) this.appendGroup(group, bucket);
      bucket = [];
    };
    for (const result of results) {
      if (skip?.has(result.command.id)) continue;
      if (result.command.group !== group) {
        flush();
        group = result.command.group;
      }
      bucket.push({ kind: "result", result });
    }
    flush();
  }

  private suggestions(): IntentResult[] {
    const ids = ["open:files", "workspace:find", "appearance:theme", "workspace:new-note"];
    const out: IntentResult[] = [];
    for (const id of ids) {
      const command = this.kernel.intents.get(id);
      if (command) out.push({ command, score: 0, indices: [] });
      if (out.length === 3) break;
    }
    return out;
  }

  private renderRow(row: BarRow, index: number): HTMLElement {
    const command = row.kind === "recent" ? null : row.result.command;
    const recent = row.kind === "recent" ? row.recent : null;
    const element = el("div", {
      className: "intent-result",
      attrs: {
        id: `aether-intent-option-${index}`,
        role: "option",
        "aria-selected": "false",
      },
      dataset: { index: String(index), kind: row.kind },
    });
    element.append(
      el("span", {
        className: "intent-result-glyph",
        html: icon(command ? (command.glyph ?? "dot") : "clock", 16),
      }),
    );
    const bodyChildren: Array<Node | string> = [
      el("span", { className: "intent-result-title" }),
    ];
    let detail: string | undefined;
    if (row.kind === "forecast") detail = t("You do this around now · {input}", { input: row.input });
    else if (command) detail = command.detail;
    else if (recent) detail = t("Recall · {input}", { input: recent.input });
    if (detail) {
      bodyChildren.push(
        el("span", { className: "intent-result-detail truncate", text: detail }),
      );
    }
    const body = el("span", { className: "intent-result-body" }, bodyChildren);
    const titleEl = body.querySelector<HTMLElement>(".intent-result-title");
    if (titleEl) {
      if (command && row.kind !== "recent") {
        titleEl.replaceChildren(...highlightNodes(command.title, row.result.indices));
        if (row.result.arg) {
          titleEl.append(el("span", { className: "intent-arg mono", text: row.result.arg }));
        }
      } else if (recent) {
        titleEl.textContent = recent.title;
      }
    }
    element.append(body);
    if (command?.shortcut) {
      element.append(
        el("kbd", { className: "kbd intent-shortcut", text: formatCombo(command.shortcut) }),
      );
    }
    element.addEventListener("pointermove", () => {
      if (this.selectedIndex === index) return;
      this.selectedIndex = index;
      this.syncSelection();
    });
    element.addEventListener("click", () => this.choose(row));
    return element;
  }

  private choose(row: BarRow): void {
    if (row.kind === "recent") this.refill(row.recent.input);
    else this.run(row.result);
  }

  /** Recents are recalled, never re-run: a replay must not create duplicates. */
  private refill(input: string): void {
    this.input.value = input;
    this.input.focus();
    this.render(true);
    this.input.setSelectionRange(input.length, input.length);
  }

  private syncSelection(): void {
    const rows = this.resultsEl.querySelectorAll<HTMLElement>(".intent-result");
    rows.forEach((row) => {
      const index = Number(row.dataset.index ?? "-1");
      const selected = index === this.selectedIndex;
      row.setAttribute("aria-selected", String(selected));
      if (selected) {
        row.dataset.selected = "true";
        this.input.setAttribute("aria-activedescendant", row.id);
        row.scrollIntoView({ block: "nearest" });
      } else {
        row.removeAttribute("data-selected");
      }
    });
  }

  private run(result: IntentResult): void {
    const query = this.input.value;
    const replay =
      result.arg !== undefined && result.command.prefix
        ? `${result.command.prefix} ${result.arg}`.trim()
        : (result.command.prefix ?? result.command.title);
    rememberIntent(this.store, {
      id: result.command.id,
      input: replay,
      title: result.command.title,
    });
    // Recents answer "what did I run"; the senses answer "what does this hour
    // mean", and they are not in the entry: see shell/presence/habits.ts.
    this.senses?.observe({ id: result.command.id, input: replay, title: result.command.title });
    this.input.value = "";
    this.input.blur();
    this.close();
    this.kernel.bus.emit("intent:run", {
      id: result.command.id,
      title: result.command.title,
      input: query,
    });
    try {
      const outcome = result.command.run(result.arg ?? "");
      if (outcome instanceof Promise) {
        outcome.catch((error: unknown) => {
          this.kernel.notify(t("Intent failed: {error}", { error: String(error) }), "error");
        });
      }
    } catch (error) {
      this.kernel.notify(t("Intent failed: {error}", { error: (error as Error).message }), "error");
    }
  }

  private close(): void {
    this.open = false;
    this.resultsEl.hidden = true;
    this.chipsEl.hidden = true;
    this.panelEl.hidden = true;
    this.input.setAttribute("aria-expanded", "false");
    this.input.removeAttribute("aria-activedescendant");
  }

  dispose(): void {
    this.detachPointer();
  }
}

/** Convert fuzzy indices to DOM nodes without innerHTML. */
function highlightNodes(text: string, indices: number[]): Node[] {
  if (indices.length === 0) return [document.createTextNode(text)];
  const set = new Set(indices);
  const nodes: Node[] = [];
  let buffer = "";
  let marking = false;
  const flush = (): void => {
    if (!buffer) return;
    if (marking) {
      const mark = document.createElement("mark");
      mark.className = "match";
      mark.textContent = buffer;
      nodes.push(mark);
    } else {
      nodes.push(document.createTextNode(buffer));
    }
    buffer = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const next = set.has(i);
    if (next !== marking) {
      flush();
      marking = next;
    }
    buffer += text[i] ?? "";
  }
  flush();
  return nodes;
}
