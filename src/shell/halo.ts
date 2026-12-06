import type { Kernel } from "@/kernel/kernel";
import type {
  HaloAction,
  HaloKind,
  HaloRequest,
} from "@/shared/types";
import { clamp, debounce } from "@/shared/util";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { copyText } from "@/design/platform";

/**
 * Contextual action halo: a small toolbar that follows the current selection
 * in the stage and offers the operations that make sense for its shape.
 */
export class Halo {
  readonly element: HTMLElement;

  private readonly kernel: Kernel;
  private readonly offs: Array<() => void> = [];
  private readonly scheduleSelection = debounce(() => this.readSelection(), 130);
  private request: HaloRequest | null = null;
  private suppressUntil = 0;
  private activeIndex = 0;
  private buttons: HTMLButtonElement[] = [];
  private actions: HaloAction[] = [];

  constructor(kernel: Kernel) {
    this.kernel = kernel;
    this.element = el("div", {
      className: "halo",
      attrs: {
        role: "toolbar",
        "aria-label": "Contextual actions",
        "aria-orientation": "horizontal",
      },
    });
    this.element.hidden = true;
    document.body.append(this.element);

    document.addEventListener("selectionchange", this.onSelectionChange);
    this.offs.push(() => document.removeEventListener("selectionchange", this.onSelectionChange));

    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return;
      if (this.element.contains(event.target)) {
        event.preventDefault();
        return;
      }
      this.hide();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    this.offs.push(() => document.removeEventListener("pointerdown", onPointerDown, true));

    const onKeydown = (event: KeyboardEvent): void => {
      if (this.element.hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.hide();
        return;
      }
      if (this.buttons.length === 0) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      const inHalo = target instanceof Node && this.element.contains(target);
      const inField =
        target instanceof HTMLElement &&
        Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
      if (inField && !inHalo) return;

      const move = (delta: number): void => {
        event.preventDefault();
        this.activeIndex =
          (this.activeIndex + delta + this.buttons.length) % this.buttons.length;
        this.syncActive(true);
      };

      if (event.key === "ArrowRight" || event.key === "ArrowDown") move(1);
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") move(-1);
      else if (event.key === "Home") {
        event.preventDefault();
        this.activeIndex = 0;
        this.syncActive(true);
      } else if (event.key === "End") {
        event.preventDefault();
        this.activeIndex = this.buttons.length - 1;
        this.syncActive(true);
      } else if (event.key === "Enter" && !inHalo) {
        event.preventDefault();
        this.runActive();
      }
    };
    document.addEventListener("keydown", onKeydown);
    this.offs.push(() => document.removeEventListener("keydown", onKeydown));

    const hide = (): void => this.hide();
    window.addEventListener("resize", hide);
    document.addEventListener("scroll", hide, true);
    this.offs.push(() => window.removeEventListener("resize", hide));
    this.offs.push(() => document.removeEventListener("scroll", hide, true));
  }

  show(request: HaloRequest): void {
    const text = request.text.trim();
    if (text.length < 2) {
      this.hide();
      return;
    }
    this.request = { ...request, text, actions: request.actions ?? [] };
    this.render();
  }

  hide(): void {
    this.element.hidden = true;
    this.element.replaceChildren();
    this.request = null;
    this.buttons = [];
    this.actions = [];
    this.activeIndex = 0;
  }

  dispose(): void {
    this.scheduleSelection.cancel();
    this.hide();
    this.element.remove();
    for (const off of this.offs) off();
  }

  private onSelectionChange = (): void => {
    this.scheduleSelection();
  };

  private readSelection(): void {
    if (performance.now() < this.suppressUntil) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const text = selection.toString().trim();
    if (text.length < 2) return;
    const anchorNode = selection.anchorNode;
    const anchorElement =
      anchorNode instanceof Element ? anchorNode : (anchorNode?.parentElement ?? null);
    if (!anchorElement?.closest(".stage")) return;
    if (anchorElement.closest("input, textarea, [contenteditable='true']")) return;

    let anchor: HaloRequest["anchor"];
    try {
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        anchor = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }
    } catch {
      // A detached range has no rectangle; fall back to the stage centre.
    }

    this.show({ text, kind: detectKind(text), anchor, source: "selection" });
  }

  private render(): void {
    const request = this.request;
    if (!request) return;
    this.element.replaceChildren();
    this.buttons = [];

    const actions = this.actionsFor(request);
    this.actions = actions;
    for (const action of actions) {
      const button = el("button", {
        className: "halo-action",
        attrs: { type: "button", title: action.label },
        dataset: { action: action.id },
      }, [
        el("span", { className: "halo-glyph", html: icon(action.glyph ?? "dot", 14) }),
        el("span", { className: "halo-label", text: action.label }),
      ]);
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("click", () => this.execute(action));
      this.element.append(button);
      this.buttons.push(button);
    }

    this.element.append(
      el("span", {
        className: "halo-preview truncate",
        text: request.text.replace(/\s+/g, " ").trim(),
        title: request.text,
      }),
      el("span", { className: "halo-kind mono", text: request.kind.toUpperCase() }),
    );
    this.activeIndex = 0;
    this.syncActive(false);
    this.element.hidden = false;
    this.element.style.visibility = "hidden";
    this.position(request);
    this.element.style.visibility = "visible";
  }

  private syncActive(focusButton: boolean): void {
    this.buttons.forEach((button, index) => {
      const active = index === this.activeIndex;
      button.dataset.active = String(active);
      button.tabIndex = active ? 0 : -1;
      if (active && focusButton) button.focus({ preventScroll: true });
    });
  }

  private runActive(): void {
    const action = this.actions[this.activeIndex];
    if (action) this.execute(action);
  }

  private execute(action: HaloAction): void {
    const request = this.request;
    if (!request) return;
    this.suppressUntil = performance.now() + 300;
    this.hide();
    try {
      const outcome = action.run(request.text);
      if (outcome instanceof Promise) {
        outcome.catch((error: unknown) =>
          this.kernel.notify(`Halo action failed: ${String(error)}`, "error"),
        );
      }
    } catch (error) {
      this.kernel.notify(`Halo action failed: ${(error as Error).message}`, "error");
    }
  }

  private actionsFor(request: HaloRequest): HaloAction[] {
    const custom = request.actions ?? [];
    const ids = new Set(custom.map((action) => action.id));
    const defaults: HaloAction[] = [];
    if (!ids.has("copy")) {
      defaults.push({
        id: "copy",
        label: "Copy",
        glyph: "copy",
        run: async (text) => {
          const ok = await copyText(text);
          this.kernel.notify(
            ok ? "Copied selection." : "Clipboard is unavailable.",
            ok ? "success" : "warn",
          );
        },
      });
    }
    if (!ids.has("save")) {
      defaults.push({
        id: "save",
        label: "Save to VFS",
        glyph: "save",
        run: (text) => this.saveToVfs(text),
      });
    }
    if (!ids.has("analyze")) {
      defaults.push({
        id: "analyze",
        label: "Analyze",
        glyph: "cpu",
        run: (text) => this.analyze(text),
      });
    }
    if (!ids.has("find")) {
      defaults.push({
        id: "find",
        label: "Find",
        glyph: "search",
        run: (text) => {
          this.kernel.launch("files", { query: text.split("\n")[0]?.slice(0, 80) ?? text });
        },
      });
    }
    if (!ids.has("shell") && !request.text.includes("\n") && request.text.length <= 240) {
      defaults.push({
        id: "shell",
        label: "Run in shell",
        glyph: "terminal",
        run: (text) => {
          this.kernel.launch("terminal", { command: text });
        },
      });
    }
    return [...custom, ...defaults];
  }

  private saveToVfs(text: string): void {
    const stamp = new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[-:T]/g, "")
      .slice(2);
    const path = `/notes/Selection-${stamp}.md`;
    try {
      this.kernel.fs.write(
        path,
        `# Selection\n\n${text
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n")}\n`,
        { createParents: true },
      );
      this.kernel.launch("notes", { path });
      this.kernel.notify(`Selection saved to ${path}`, "success");
    } catch (error) {
      this.kernel.notify(`Could not save selection: ${(error as Error).message}`, "error");
    }
  }

  private analyze(text: string): void {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const chars = text.length;
    const numbers = (text.match(/-?\d+(?:[.,]\d+)?/g) ?? []).map((value) =>
      Number(value.replace(",", ".")),
    );
    let detail = `${words} words · ${chars} chars · ${text.split("\n").length} lines`;
    if (numbers.length > 0) {
      const sum = numbers.reduce((total, value) => total + value, 0);
      const average = sum / numbers.length;
      detail += ` · ${numbers.length} numbers · sum ${round(sum)} · avg ${round(average)}`;
    }
    this.kernel.notify(`Analyze — ${detail}`, "info");
  }

  private position(request: HaloRequest): void {
    const rect = this.element.getBoundingClientRect();
    const anchor = request.anchor ?? fallbackAnchor();
    const margin = 12;
    const width = rect.width || 320;
    const height = rect.height || 40;
    let left = anchor.x + (anchor.width ?? 0) / 2 - width / 2;
    let top = anchor.y - height - 10;
    if (top < 10) top = anchor.y + (anchor.height ?? 0) + 12;
    left = clamp(left, margin, Math.max(margin, window.innerWidth - width - margin));
    top = clamp(top, margin, Math.max(margin, window.innerHeight - height - margin));
    this.element.style.left = `${Math.round(left)}px`;
    this.element.style.top = `${Math.round(top)}px`;
  }
}

function fallbackAnchor(): { x: number; y: number; width: number; height: number } {
  const stage = document.querySelector<HTMLElement>(".stage");
  const rect = stage?.getBoundingClientRect();
  if (!rect) return { x: window.innerWidth / 2, y: 120, width: 0, height: 0 };
  return { x: rect.x + rect.width / 2, y: rect.y + 96, width: 0, height: 0 };
}

function detectKind(text: string): HaloKind {
  const trimmed = text.trim();
  if (/^\/[^\s]*$/.test(trimmed) || /^[\w.-]+(\/[\w.-]+)+$/.test(trimmed)) return "path";
  if (/^-?\d+(?:[.,]\d+)?$/.test(trimmed)) return "number";
  if (/^[[{]/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      return "text";
    }
  }
  return "text";
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
