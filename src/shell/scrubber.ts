/**
 * The time axis.
 *
 * The timeline used to be a dialog you opened; a dialog is a place you go, and
 * going somewhere costs a context switch. This is a permanent, 18px rail above
 * the intent console: drag it and the stage *is* an earlier moment, or press
 * Fork and keep both.
 *
 * Cost model: `History.snapshotAt` caches materialised states, so a drag is a
 * pointer move plus one restore — not a re-simulation of the workspace.
 */
import type { Kernel } from "@/kernel/kernel";
import type { HistorySummary } from "@/shared/types";
import { el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { formatRelative } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./scrubber.css";

export interface ScrubberHost {
  kernel: Kernel;
  openTimeline: () => void;
}

const DRAG_SETTLE_MS = 70;

export function mountScrubber(host: HTMLElement, options: ScrubberHost): () => void {
  const { kernel } = options;
  let dragging = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let lastIndex = -1;

  const ticks = el("div", { className: "scrub-ticks" });
  const handle = el("span", { className: "scrub-handle", attrs: { "aria-hidden": "true" } });
  const label = el("span", { className: "scrub-label mono" });
  const distance = el("span", { className: "scrub-distance mono" });
  const forkBtn = el("button", {
    className: "scrub-action",
    html: `${icon("layers", 12)}<span>${t("Fork")}</span>`,
    attrs: { type: "button", title: t("Continue from this moment in a new branch"), "data-role": "scrub-fork" },
  });
  const historyBtn = el("button", {
    className: "scrub-action",
    html: `${icon("clock", 12)}<span>${t("History")}</span>`,
    attrs: { type: "button", title: t("Open the full timeline"), "data-role": "scrub-history" },
  });

  const track = el(
    "div",
    {
      className: "scrub-track",
      attrs: {
        role: "slider",
        tabindex: "0",
        "aria-label": t("Workspace timeline"),
        "aria-valuemin": "1",
        "aria-valuemax": "1",
        "aria-valuenow": "1",
        "data-role": "scrub-track",
      },
    },
    [ticks, handle],
  );

  const rail = el("div", { className: "scrubber" }, [
    el("span", { className: "micro scrub-caption", text: t("Time") }),
    track,
    el("div", { className: "scrub-readout" }, [label, distance]),
    el("div", { className: "scrub-actions" }, [forkBtn, historyBtn]),
  ]);

  host.append(rail);

  const state = (): { entries: HistorySummary[]; cursor: number } => kernel.history.timeline();

  const indexFromX = (clientX: number): number => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const { entries } = state();
    return Math.round(ratio * Math.max(0, entries.length - 1));
  };

  const render = (): void => {
    const { entries, cursor } = state();
    const total = entries.length;
    const ratio = total <= 1 ? 1 : cursor / (total - 1);
    handle.style.setProperty("--at", `${(ratio * 100).toFixed(2)}%`);
    track.setAttribute("aria-valuemax", String(Math.max(1, total)));
    track.setAttribute("aria-valuenow", String(cursor + 1));
    track.dataset.branch = kernel.history.branchName;

    const entry = entries[cursor];
    setText(
      label,
      entry
        ? `${String(cursor + 1).padStart(2, "0")}/${String(total).padStart(2, "0")} · ${entry.label} · ${formatRelative(entry.at)}`
        : t("No states yet"),
    );
    const change = kernel.history.distanceTo(cursor);
    setText(
      distance,
      change.total === 0 ? t("in sync") : t("{count} node(s) differ", { count: change.total }),
    );
    distance.dataset.state = change.total === 0 ? "sync" : "diff";

    if (ticks.childElementCount !== total) {
      ticks.replaceChildren(
        ...entries.map((item) =>
          el("span", {
            className: "scrub-tick",
            dataset: { kind: item.kind },
            attrs: { title: `${item.label} · ${formatRelative(item.at)}` },
          }),
        ),
      );
    }
    lastIndex = cursor;
  };

  const scrubTo = (index: number, immediate = false): void => {
    lastIndex = index;
    const apply = (): void => {
      settleTimer = undefined;
      if (!kernel.history.restore(index)) render();
    };
    if (immediate) {
      if (settleTimer !== undefined) clearTimeout(settleTimer);
      apply();
      return;
    }
    if (settleTimer !== undefined) clearTimeout(settleTimer);
    settleTimer = setTimeout(apply, DRAG_SETTLE_MS);
  };

  const onPointerDown = (event: PointerEvent): void => {
    dragging = true;
    try {
      track.setPointerCapture(event.pointerId);
    } catch {
      // No capture (synthetic or already-released pointer): the move handler
      // still works while the pointer stays over the rail.
    }
    track.dataset.dragging = "true";
    scrubTo(indexFromX(event.clientX), true);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    scrubTo(indexFromX(event.clientX));
  };
  const onPointerUp = (event: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    track.removeAttribute("data-dragging");
    try {
      if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
    } catch {
      // Nothing to release.
    }
    scrubTo(indexFromX(event.clientX), true);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const { entries, cursor } = state();
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = cursor + (event.key === "ArrowLeft" ? -1 : 1);
      if (next < 0 || next >= entries.length) return;
      scrubTo(next, true);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      scrubTo(event.key === "Home" ? 0 : entries.length - 1, true);
    }
  };

  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("pointermove", onPointerMove);
  track.addEventListener("pointerup", onPointerUp);
  track.addEventListener("pointercancel", onPointerUp);
  track.addEventListener("keydown", onKeyDown);

  forkBtn.addEventListener("click", () => {
    const { cursor } = state();
    const id = kernel.history.fork(undefined, cursor);
    if (!id) {
      kernel.notify(t("There is nothing to fork here."), "warn");
      return;
    }
    kernel.notify(
      t("Forked at state {index}. Both timelines are kept; History switches between them.", {
        index: cursor + 1,
      }),
      "success",
    );
    render();
  });
  historyBtn.addEventListener("click", () => options.openTimeline());

  const off = kernel.bus.on("history:change", () => render());
  const offRestore = kernel.bus.on("history:restore", () => render());

  render();

  return () => {
    if (settleTimer !== undefined) clearTimeout(settleTimer);
    off();
    offRestore();
    track.removeEventListener("pointerdown", onPointerDown);
    track.removeEventListener("pointermove", onPointerMove);
    track.removeEventListener("pointerup", onPointerUp);
    track.removeEventListener("pointercancel", onPointerUp);
    track.removeEventListener("keydown", onKeyDown);
    rail.remove();
    void lastIndex;
  };
}
