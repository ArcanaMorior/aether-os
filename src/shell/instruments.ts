/**
 * Instruments: one dock for everything pinned to the stage.
 *
 * There used to be two floating panels — a lens dock on the right and a flows
 * dock at the bottom — saying the same thing in two vocabularies: *what I asked
 * the machine to keep an eye on*. They are one thing:
 *
 * - a **lens** is a query kept in view;
 * - a **flow** is a live recipe kept in view.
 *
 * One panel, two sections, one place to remove either. Fewer surfaces is the
 * cheapest usability work there is.
 */
import type { Kernel } from "@/kernel/kernel";
import type { Lens } from "@/kernel/lenses";
import type { SurfaceNode } from "@/kernel/surface";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { t } from "@/shared/i18n";
import { renderSurface } from "./surface-view";
import "./instruments.css";

const REFRESH_MS = 300;

export interface InstrumentsOptions {
  kernel: Kernel;
  openPipeboard: () => void;
}

export function mountInstruments(host: HTMLElement, options: InstrumentsOptions): () => void {
  const { kernel } = options;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * On a phone the dock is a sheet across the width, so an open one covers the text
   * from the first paint — reported from an installed PWA on Android as "everything
   * overlapping". It starts collapsed there: a title bar with the count, opened when
   * it is wanted. On a desktop the same panel floats in a corner and can stay open.
   * Short viewports count as phones here: a phone on its side is 866 px wide but only
   * 308 px tall, where a 173 px panel is more than half the screen.
   */
  const narrow = typeof matchMedia === "function" && matchMedia("(max-width: 720px), (max-height: 520px)").matches;
  let collapsed = narrow;

  const lensesEl = el("div", { className: "inst-lenses", attrs: { "data-role": "lens-list" } });
  const flowsEl = el("div", { className: "inst-flows", attrs: { "data-role": "flow-list" } });
  const countEl = el("span", { className: "inst-count mono", text: "0" });
  const manageBtn = el("button", {
    className: "inst-action",
    html: icon("link", 12),
    attrs: { type: "button", title: t("Manage recipes"), "aria-label": t("Manage recipes") },
  });
  const collapseBtn = el("button", {
    className: "inst-action inst-collapse",
    html: icon("chevron-down", 12),
    attrs: { type: "button", "aria-expanded": "true", "aria-label": t("Collapse instruments") },
  });

  const panel = el(
    "aside",
    { className: "instruments", attrs: { "aria-label": t("Instruments"), "data-role": "instruments" } },
    [
      el("header", { className: "inst-head" }, [
        el("span", { className: "inst-dot", attrs: { "aria-hidden": "true" } }),
        el("span", { className: "micro", text: t("Instruments") }),
        countEl,
        el("span", { className: "spacer" }),
        manageBtn,
        collapseBtn,
      ]),
      el("div", { className: "inst-body" }, [
        el("div", { className: "inst-section", attrs: { "data-role": "lenses" } }, [
          el("span", { className: "inst-label micro", text: t("Queries") }),
          lensesEl,
        ]),
        el("div", { className: "inst-section", attrs: { "data-role": "flows" } }, [
          el("span", { className: "inst-label micro", text: t("Flows") }),
          flowsEl,
        ]),
      ]),
    ],
  );
  if (collapsed) {
    panel.dataset.collapsed = "true";
    collapseBtn.setAttribute("aria-expanded", "false");
  }
  host.append(panel);

  manageBtn.addEventListener("click", () => options.openPipeboard());
  collapseBtn.addEventListener("click", () => {
    collapsed = !collapsed;
    panel.dataset.collapsed = String(collapsed);
    collapseBtn.setAttribute("aria-expanded", String(!collapsed));
  });

  /* ——— Lenses ————————————————————————————————————————— */

  const lensSurface = (lens: Lens): SurfaceNode => {
    const hits = kernel.lensResults(lens);
    if (lens.kind === "count") return { type: "stat", label: lens.name, value: String(hits.length) };
    return {
      type: "list",
      items: hits.slice(0, lens.limit).map((hit) => ({
        text: hit.path,
        detail: hit.openTasks > 0 ? `${hit.openTasks} open` : hit.snippet.slice(0, 48),
        action: `open:${hit.path}`,
      })),
      empty: t("Nothing matches “{query}”.", { query: lens.query }),
    };
  };

  const openPath = (path: string): void => {
    if (/\.(md|markdown|txt)$/i.test(path)) kernel.launch("notes", { path });
    else kernel.launch("files", { path });
  };

  const renderLenses = (): void => {
    lensesEl.replaceChildren();
    const lenses = kernel.lenses.list();
    if (lenses.length === 0) {
      lensesEl.append(el("p", { className: "inst-empty faint", text: t("No queries pinned.") }));
      return;
    }
    for (const lens of lenses) {
      const block = el("div", { className: "inst-block", dataset: { id: lens.id } });
      const head = el("div", { className: "inst-block-head" }, [
        el("span", { className: "inst-name truncate", text: lens.name, attrs: { title: lens.query } }),
        el("span", { className: "inst-query mono truncate", text: lens.query }),
      ]);
      const remove = el("button", {
        className: "inst-remove",
        html: icon("close", 11),
        attrs: { type: "button", "aria-label": t("Remove lens {name}", { name: lens.name }) },
      });
      remove.addEventListener("click", () => kernel.lenses.remove(lens.id));
      head.append(remove);
      const body = el("div", { className: "inst-surface" });
      renderSurface(body, lensSurface(lens), {
        action: (action) => {
          if (action.startsWith("open:")) openPath(action.slice(5));
        },
      });
      block.append(head, body);
      lensesEl.append(block);
    }
  };

  /* ——— Flows ——————————————————————————————————————————— */

  const renderFlows = (): void => {
    flowsEl.replaceChildren();
    const live = kernel.recipes.liveRecipes();
    if (live.length === 0) {
      flowsEl.append(el("p", { className: "inst-empty faint", text: t("No live flows. Mark a recipe live in the pipeboard.") }));
      return;
    }
    for (const recipe of live) {
      const output = kernel.liveOutputOf(recipe.id);
      const row = el("div", { className: "inst-block", dataset: { id: recipe.id } });
      const head = el("div", { className: "inst-block-head" }, [
        el("span", { className: "inst-name truncate", text: recipe.name, attrs: { title: recipe.transform } }),
        el("span", { className: "inst-query mono truncate", text: output ? "live" : "idle" }),
      ]);
      const stop = el("button", {
        className: "inst-remove",
        html: icon("pause", 11),
        attrs: { type: "button", title: t("Stop this flow"), "aria-label": t("Stop {name}", { name: recipe.name }) },
      });
      stop.addEventListener("click", () => {
        kernel.recipes.setLive(recipe.id, false);
        kernel.notify(t("Flow stopped: {name}", { name: recipe.name }), "info");
      });
      head.append(stop);
      const value = el("div", {
        className: "inst-value mono truncate",
        text: !output
          ? t("waiting for the source")
          : output.filtered
            ? t("— filtered —")
            : output.preview || t("empty"),
        attrs: { "data-role": "flow-value" },
      });
      if (output?.filtered) value.dataset.filtered = "true";
      row.append(head, value);
      flowsEl.append(row);
    }
  };

  const render = (): void => {
    renderLenses();
    renderFlows();
    const total = kernel.lenses.list().length + kernel.recipes.liveRecipes().length;
    countEl.textContent = String(total);
    panel.dataset.state = total > 0 ? "on" : "empty";
  };

  const schedule = (): void => {
    if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      render();
    }, REFRESH_MS);
  };

  const offs = [
    kernel.bus.on("lenses:change", () => render()),
    kernel.bus.on("recipes:change", () => render()),
    kernel.bus.on("recipe:live", () => schedule()),
    // A query re-runs when the index has the change, not before.
    kernel.bus.on("index:update", () => schedule()),
  ];

  render();

  return () => {
    if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    for (const off of offs) off();
    panel.remove();
  };
}
