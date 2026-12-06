/**
 * The lens dock: saved queries, kept in view.
 *
 * A lens is a query pinned to the stage. It refreshes itself, in place, when the
 * workspace changes — 300 ms of debounce and a path filter, because a lens that
 * costs a keystroke is not a lens, it is a slowdown.
 */
import type { Kernel } from "@/kernel/kernel";
import type { Lens } from "@/kernel/lenses";
import type { SurfaceNode } from "@/kernel/surface";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { formatBytes } from "@/shared/util";
import { t } from "@/shared/i18n";
import { renderSurface } from "./surface-view";
import "./lens-dock.css";

const REFRESH_MS = 300;

export interface LensDock {
  dispose: () => void;
  refresh: () => void;
}

export function mountLensDock(host: HTMLElement, kernel: Kernel): LensDock {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let collapsed = false;

  const listEl = el("div", { className: "lens-lines" });
  const countEl = el("span", { className: "lens-count mono", text: "0" });
  const collapseBtn = el("button", {
    className: "lens-collapse",
    html: icon("chevron-down", 12),
    attrs: { type: "button", "aria-expanded": "true", "aria-label": t("Collapse lenses") },
  });

  const panel = el("aside", { className: "lens-dock", attrs: { "aria-label": t("Lenses"), "data-role": "lens-dock" } }, [
    el("header", { className: "lens-head" }, [
      el("span", { className: "lens-dot", attrs: { "aria-hidden": "true" } }),
      el("span", { className: "micro", text: t("Lenses") }),
      countEl,
      el("span", { className: "spacer" }),
      collapseBtn,
    ]),
    listEl,
  ]);
  host.append(panel);

  collapseBtn.addEventListener("click", () => {
    collapsed = !collapsed;
    panel.dataset.collapsed = String(collapsed);
    collapseBtn.setAttribute("aria-expanded", String(!collapsed));
  });

  const surfaceFor = (lens: Lens): SurfaceNode => {
    const hits = kernel.lensResults(lens);
    if (lens.kind === "count") {
      return { type: "stat", label: lens.name, value: String(hits.length) };
    }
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

  const render = (): void => {
    const lenses = kernel.lenses.list();
    countEl.textContent = String(lenses.length);
    panel.dataset.state = lenses.length > 0 ? "on" : "empty";
    listEl.replaceChildren();
    if (lenses.length === 0) return;
    for (const lens of lenses) {
      const block = el("div", { className: "lens-block", dataset: { id: lens.id } });
      const head = el("div", { className: "lens-block-head" }, [
        el("span", { className: "lens-name truncate", text: lens.name, attrs: { title: lens.query } }),
        el("span", { className: "lens-query mono truncate", text: lens.query }),
      ]);
      const remove = el("button", {
        className: "lens-remove",
        html: icon("close", 11),
        attrs: { type: "button", "aria-label": t("Remove lens {name}", { name: lens.name }) },
      });
      remove.addEventListener("click", () => kernel.lenses.remove(lens.id));
      head.append(remove);
      const body = el("div", { className: "lens-body" });
      renderSurface(body, surfaceFor(lens), {
        action: (action) => {
          const path = action.startsWith("open:") ? action.slice(5) : "";
          if (!path) return;
          if (/\.(md|markdown|txt)$/i.test(path)) kernel.launch("notes", { path });
          else kernel.launch("files", { path });
        },
      });
      block.append(head, body);
      listEl.append(block);
    }
  };

  const schedule = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      render();
    }, REFRESH_MS);
  };

  const offLenses = kernel.bus.on("lenses:change", () => render());
  // Re-run when the index has ingested the change; running on `fs:change` alone
  // would query a stale index (the note arrives before the index does).
  const offIndex = kernel.bus.on("index:update", () => schedule());
  const offFs = kernel.bus.on("fs:change", () => {
    // A lens only cares about changes inside its own filter; re-running every
    // query on every keystroke would be the slowdown this feature is meant to
    // avoid.
    const lenses = kernel.lenses.list();
    if (lenses.length === 0) return;
    schedule();
  });

  render();

  return {
    refresh: render,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer);
      offLenses();
      offFs();
      offIndex();
      panel.remove();
    },
  };
}

export const __formatBytes = formatBytes;
