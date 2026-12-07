import type { Kernel } from "@/kernel/kernel";
import { setText } from "@/design/dom";
import { formatBytes, formatClock, formatDay, formatDuration } from "@/shared/util";
import { t } from "@/shared/i18n";

/**
 * One line, two owners: the ambient session counters and the receipts.
 *
 * The counters are the resting state — modules, nodes, bytes — and they own the
 * line whenever nothing is happening. After an action the receipts take it for a
 * few seconds and say what the kernel just did, then hand it back. One writer at
 * a time, no thread of text growing sideways.
 */
export class ConsoleLine {
  private holdUntil = 0;

  constructor(private readonly write: (text: string) => void) {}

  /** The resting state. Ignored while a receipt is on screen. */
  ambient(text: string): void {
    if (Date.now() >= this.holdUntil) this.write(text);
  }

  /** A receipt: what just happened, held long enough to be read. */
  say(text: string, holdMs = 4200): void {
    this.holdUntil = Date.now() + holdMs;
    this.write(text);
  }

  get busy(): boolean {
    return Date.now() < this.holdUntil;
  }
}

export interface SessionViews {
  clockTime: HTMLElement;
  clockDay: HTMLElement;
  statModules: HTMLElement;
  statNodes: HTMLElement;
  statEvents: HTMLElement;
  statUptime: HTMLElement;
}

/** Masthead clock. One timer, one write per element, every 15 s. */
export function startClock(views: SessionViews, timers: Array<ReturnType<typeof setInterval>>): void {
  const update = (): void => {
    const now = new Date();
    setText(views.clockTime, formatClock(now));
    setText(views.clockDay, formatDay(now));
  };
  update();
  timers.push(setInterval(update, 15_000));
}

/** Writes the session counters and mirrors a summary into the intent bar. */
export function updateSessionStats(
  kernel: Kernel,
  views: SessionViews,
  setBarStats: ConsoleLine,
): void {
  const processes = kernel.processes.list();
  setText(views.statModules, String(processes.length));
  setText(views.statNodes, String(kernel.fs.nodeCount));
  setText(views.statEvents, String(kernel.bus.emissions));
  setText(views.statUptime, formatDuration(kernel.uptimeMs));
  setBarStats.ambient(
    t("{mods} MOD · {nodes} NODES · {size}", {
      mods: String(processes.length).padStart(2, "0"),
      nodes: kernel.fs.nodeCount,
      size: formatBytes(kernel.fs.byteSize),
    }),
  );
}

/** Session telemetry: immediate first paint, then a 1 s tick. */
export function startSessionStats(
  kernel: Kernel,
  views: SessionViews,
  setBarStats: ConsoleLine,
  timers: Array<ReturnType<typeof setInterval>>,
): void {
  updateSessionStats(kernel, views, setBarStats);
  timers.push(setInterval(() => updateSessionStats(kernel, views, setBarStats), 1000));
}
