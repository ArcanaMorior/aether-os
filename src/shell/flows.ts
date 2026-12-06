/**
 * The flows dock: live recipes, running with nothing opened for them.
 *
 * A recipe that is marked live does not need its target module. The kernel taps
 * every publish, applies the chain and reports the result, so this dock is the
 * whole surface: what you switched on, and what it is producing right now.
 */
import type { Kernel } from "@/kernel/kernel";
import type { PipeRecipe } from "@/kernel/recipes";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { formatRelative } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./flows.css";

export interface FlowsHost {
  kernel: Kernel;
  openPipeboard: () => void;
}

const MAX_ROWS = 6;

export function mountFlows(host: HTMLElement, options: FlowsHost): () => void {
  const { kernel } = options;
  let collapsed = false;

  const rowsEl = el("div", { className: "flows-rows" });
  const countEl = el("span", { className: "flows-count mono", text: "0" });
  const openBtn = el("button", {
    className: "flows-open",
    html: icon("link", 12),
    attrs: { type: "button", title: t("Manage recipes"), "aria-label": t("Manage recipes") },
  });
  const collapseBtn = el("button", {
    className: "flows-collapse",
    html: icon("chevron-down", 12),
    attrs: { type: "button", "aria-expanded": "true", "aria-label": t("Collapse flows") },
  });

  const panel = el("aside", { className: "flows", attrs: { "aria-label": t("Live flows"), "data-role": "flows" } }, [
    el("header", { className: "flows-head" }, [
      el("span", { className: "flows-dot", attrs: { "aria-hidden": "true" } }),
      el("span", { className: "micro", text: t("Flows") }),
      countEl,
      el("span", { className: "spacer" }),
      openBtn,
      collapseBtn,
    ]),
    rowsEl,
  ]);
  host.append(panel);

  openBtn.addEventListener("click", () => options.openPipeboard());
  collapseBtn.addEventListener("click", () => {
    collapsed = !collapsed;
    panel.dataset.collapsed = String(collapsed);
    collapseBtn.setAttribute("aria-expanded", String(!collapsed));
  });

  /** The text a flow row shows, with the three states kept explicit. */
  const outputText = (output: { preview: string; filtered: boolean } | undefined): string => {
    if (!output) return t("waiting for the source");
    if (output.filtered) return t("— filtered —");
    return output.preview || t("empty");
  };

  const renderRow = (recipe: PipeRecipe): HTMLElement => {
    const output = kernel.liveOutputOf(recipe.id);
    const row = el("div", { className: "flow", dataset: { id: recipe.id } });
    row.append(
      el("div", { className: "flow-head" }, [
        el("span", { className: "flow-name truncate", text: recipe.name, attrs: { title: recipe.name } }),
        el("span", {
          className: "flow-time mono",
          text: output ? formatRelative(output.at) : t("idle"),
        }),
      ]),
      el("div", {
        className: "flow-value mono truncate",
        text: outputText(output),
        attrs: { "data-role": "flow-value" },
      }),
    );
    const stop = el("button", {
      className: "flow-stop",
      html: icon("pause", 11),
      attrs: { type: "button", title: t("Stop this flow"), "aria-label": t("Stop {name}", { name: recipe.name }) },
    });
    stop.addEventListener("click", () => {
      kernel.recipes.setLive(recipe.id, false);
      kernel.notify(t("Flow stopped: {name}", { name: recipe.name }), "info");
      render();
    });
    row.append(stop);
    return row;
  };

  const render = (): void => {
    const live = kernel.recipes.liveRecipes();
    setText(countEl, String(live.length));
    panel.dataset.state = live.length > 0 ? "live" : "empty";
    if (live.length === 0) {
      clear(rowsEl);
      rowsEl.append(
        el("p", {
          className: "flows-empty faint",
          text: t("No live flows. Mark a recipe live in the pipeboard and it runs here."),
        }),
      );
      return;
    }
    clear(rowsEl);
    for (const recipe of live.slice(0, MAX_ROWS)) rowsEl.append(renderRow(recipe));
  };

  // A publish updates one row in place: no rebuild, no flicker.
  const offLive = kernel.bus.on("recipe:live", ({ id, preview, at, filtered }) => {
    const row = rowsEl.querySelector<HTMLElement>(`.flow[data-id="${id}"]`);
    if (!row) {
      render();
      return;
    }
    const value = row.querySelector<HTMLElement>('[data-role="flow-value"]');
    if (value) {
      value.textContent = filtered ? t("— filtered —") : preview || t("empty");
      value.dataset.filtered = String(filtered);
    }
    const time = row.querySelector<HTMLElement>(".flow-time");
    if (time) time.textContent = formatRelative(at);
  });

  const offRecipes = kernel.bus.on("recipes:change", () => render());
  const offPipes = kernel.bus.on("pipe:change", () => render());

  render();

  return () => {
    offLive();
    offRecipes();
    offPipes();
    panel.remove();
  };
}
