/**
 * Renders a module's surface tree with the host's own components.
 *
 * The tree is data that already passed `validateSurface`: no markup, no
 * attributes, no listeners from the module. Every interaction becomes an action
 * *name* sent back to the module — the host never executes what a module sends.
 */
import type { SurfaceNode } from "@/kernel/surface";
import { el } from "@/design/dom";
import "./surface-view.css";

export interface SurfaceHandlers {
  action: (action: string, value?: string) => void;
}

export function renderSurface(container: HTMLElement, node: SurfaceNode, handlers: SurfaceHandlers): void {
  container.replaceChildren(build(node, handlers));
}

function build(node: SurfaceNode, handlers: SurfaceHandlers): HTMLElement {
  switch (node.type) {
    case "column":
    case "row": {
      const box = el("div", { className: `surface surface--${node.type}`, dataset: { gap: node.gap ?? "md" } });
      for (const child of node.children) box.append(build(child, handlers));
      return box;
    }
    case "text": {
      const span = el("p", {
        className: `surface-text surface-text--${node.size ?? "md"}`,
        dataset: { tone: node.tone ?? "ink" },
      });
      span.textContent = node.text;
      return span;
    }
    case "list": {
      const list = el("div", { className: "surface surface--list" });
      if (node.items.length === 0) {
        list.append(el("p", { className: "surface-empty", text: node.empty ?? "" }));
        return list;
      }
      for (const item of node.items) {
        const row = el("div", { className: "surface-item" });
        const label = el("span", { className: "surface-item-text" });
        label.textContent = item.text;
        row.append(label);
        if (item.detail) {
          const detail = el("span", { className: "surface-item-detail truncate" });
          detail.textContent = item.detail;
          row.append(detail);
        }
        if (item.action) {
          row.dataset.action = item.action;
          row.setAttribute("role", "button");
          row.tabIndex = 0;
          row.classList.add("surface-item--action");
          const fire = (): void => handlers.action(item.action ?? "", item.text);
          row.addEventListener("click", fire);
          row.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              fire();
            }
          });
        }
        list.append(row);
      }
      return list;
    }
    case "button": {
      const button = el("button", {
        className: `btn btn--sm${node.variant === "primary" ? " btn--primary" : ""}`,
        dataset: { action: node.action },
      });
      button.textContent = node.label;
      button.addEventListener("click", () => handlers.action(node.action));
      return button;
    }
    case "field": {
      const wrap = el("label", { className: "surface-field" });
      const label = el("span", { className: "surface-field-label micro" });
      label.textContent = node.label;
      const input = el("input", { className: "input surface-field-input" });
      input.value = node.value ?? "";
      if (node.placeholder) input.placeholder = node.placeholder;
      input.addEventListener("change", () => handlers.action(node.action, input.value));
      wrap.append(label, input);
      return wrap;
    }
    case "stat": {
      const box = el("div", { className: "surface-stat" });
      const value = el("span", { className: "surface-stat-value mono" });
      value.textContent = node.value;
      const label = el("span", { className: "surface-stat-label micro" });
      label.textContent = node.label;
      box.append(value, label);
      return box;
    }
    default:
      return el("div", { className: "surface-divider" });
  }
}
