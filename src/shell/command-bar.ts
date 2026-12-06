import type { Kernel } from "@/kernel/kernel";
import type { IntentResult } from "@/kernel/intents";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { formatCombo } from "@/kernel/shortcuts";
import { modLabel } from "@/shared/util";

/**
 * The intent bar is the OS's primary control: a persistent input that expands
 * into ranked, grouped actions. It only ever re-renders its own result list.
 */
export class CommandBar {
  readonly element: HTMLElement;

  private readonly kernel: Kernel;
  private readonly input: HTMLInputElement;
  private readonly resultsEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly markEl: HTMLElement;
  private results: IntentResult[] = [];
  private selectedIndex = 0;
  private open = false;
  private readonly detachPointer: () => void;

  constructor(kernel: Kernel) {
    this.kernel = kernel;

    this.markEl = el("span", { className: "intent-mark", html: icon("command", 16) });
    this.input = el("input", {
      className: "intent-input",
      attrs: {
        type: "text",
        role: "combobox",
        "aria-expanded": "false",
        "aria-controls": "aether-intent-results",
        "aria-autocomplete": "list",
        "aria-label": "Command and intent bar",
        placeholder: "Ask AETHER — open notes, theme light, find welcome…",
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
      },
    });
    this.resultsEl = el("div", {
      className: "intent-results",
      attrs: {
        id: "aether-intent-results",
        role: "listbox",
        "aria-label": "Intent results",
      },
    });
    this.resultsEl.hidden = true;
    this.statsEl = el("span", { className: "console-stats mono" });

    const intentShell = el("div", { className: "intent-shell" }, [
      el("div", { className: "intent-bar" }, [
        this.markEl,
        this.input,
        el("span", { className: "intent-mode micro", text: "Intent" }),
        el("kbd", { className: "kbd intent-key", text: `${modLabel()}K` }),
      ]),
      this.resultsEl,
    ]);

    this.element = el("footer", { className: "console", attrs: { "aria-label": "Command bar" } }, [
      el("div", { className: "console-meta" }, [
        el("span", { className: "console-led", attrs: { "aria-hidden": "true" } }),
        el("span", { className: "micro", text: "Kernel online" }),
        this.statsEl,
      ]),
      intentShell,
      el("div", { className: "console-keys" }, [
        el("span", { className: "console-hint" }, [
          el("kbd", { className: "kbd", text: `${modLabel()}K` }),
          el("span", { text: "intent" }),
        ]),
        el("span", { className: "console-hint" }, [
          el("kbd", { className: "kbd", text: "?" }),
          el("span", { text: "keys" }),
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
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex + 1) % this.results.length;
      this.syncSelection();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!this.open) {
        this.render(true);
        return;
      }
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex - 1 + this.results.length) % this.results.length;
      this.syncSelection();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!this.open) {
        this.render(true);
        return;
      }
      const result = this.results[this.selectedIndex];
      if (result) this.run(result);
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
    this.results = this.kernel.intents.search(this.input.value, 9);
    if (resetSelection) this.selectedIndex = 0;
    if (this.selectedIndex >= this.results.length) {
      this.selectedIndex = Math.max(0, this.results.length - 1);
    }
    this.resultsEl.replaceChildren();

    if (this.results.length === 0) {
      this.resultsEl.append(
        el("div", { className: "intent-empty" }, [
          el("span", { className: "micro", text: "No intent" }),
          el("p", {
            text: "Try “open notes”, “new note Field log”, “theme light” or “find welcome”.",
          }),
        ]),
      );
    } else {
      let currentGroup = "";
      this.results.forEach((result, index) => {
        if (result.command.group !== currentGroup) {
          currentGroup = result.command.group;
          this.resultsEl.append(
            el("div", { className: "intent-group", attrs: { role: "presentation" } }, [
              el("span", { className: "micro", text: currentGroup }),
            ]),
          );
        }
        this.resultsEl.append(this.renderRow(result, index));
      });
    }

    this.resultsEl.append(
      el("div", { className: "intent-footnote" }, [
        el("span", { text: "↑↓ navigate" }),
        el("span", { text: "↵ run" }),
        el("span", { text: "esc dismiss" }),
        el("span", { className: "spacer" }),
        el("span", { className: "mono", text: `${this.results.length} results` }),
      ]),
    );

    this.resultsEl.hidden = false;
    this.open = true;
    this.input.setAttribute("aria-expanded", "true");
    this.syncSelection();
  }

  private renderRow(result: IntentResult, index: number): HTMLElement {
    const row = el("div", {
      className: "intent-result",
      attrs: {
        id: `aether-intent-option-${index}`,
        role: "option",
        "aria-selected": "false",
      },
      dataset: { index: String(index) },
    });
    const glyph = el("span", {
      className: "intent-result-glyph",
      html: icon(result.command.glyph ?? "dot", 16),
    });
    const bodyChildren: Array<Node | string> = [
      el("span", { className: "intent-result-title" }),
    ];
    if (result.command.detail) {
      bodyChildren.push(
        el("span", { className: "intent-result-detail truncate", text: result.command.detail }),
      );
    }
    const body = el("span", { className: "intent-result-body" }, bodyChildren);
    const titleEl = body.querySelector<HTMLElement>(".intent-result-title");
    if (titleEl) {
      titleEl.replaceChildren(...highlightNodes(result.command.title, result.indices));
      if (result.arg) {
        titleEl.append(el("span", { className: "intent-arg mono", text: result.arg }));
      }
    }
    row.append(glyph, body);
    if (result.command.shortcut) {
      row.append(el("kbd", { className: "kbd intent-shortcut", text: formatCombo(result.command.shortcut) }));
    }
    row.addEventListener("pointermove", () => {
      if (this.selectedIndex === index) return;
      this.selectedIndex = index;
      this.syncSelection();
    });
    row.addEventListener("click", () => this.run(result));
    return row;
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
        delete row.dataset.selected;
      }
    });
  }

  private run(result: IntentResult): void {
    const query = this.input.value;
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
          this.kernel.notify(`Intent failed: ${String(error)}`, "error");
        });
      }
    } catch (error) {
      this.kernel.notify(`Intent failed: ${(error as Error).message}`, "error");
    }
  }

  private close(): void {
    this.open = false;
    this.resultsEl.hidden = true;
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
