/**
 * Receipts: the console says what the kernel just did for you.
 *
 * Every interesting thing in this system is invisible when it works — the index
 * touched a file, a rule considered and declined, three values moved through a
 * pipe. A receipt is the smallest possible answer to "is anything happening in
 * here?", and it is not decoration: every number in the line is an event that
 * actually fired, so the line can be believed and it can be wrong out loud.
 *
 * It owns the console line for a few seconds after an action and then gives it
 * back to the session counters (see `ConsoleLine`).
 */
import type { Kernel } from "@/kernel/kernel";
import { t } from "@/shared/i18n";

/** Writes are batched: an editor saves, the index touches, one receipt. */
const WINDOW_MS = 380;
const HOLD_MS = 4_200;

export function attachReceipts(
  kernel: Kernel,
  say: (text: string, holdMs?: number) => void,
): () => void {
  let writes = 0;
  let rules = 0;
  let routed = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    timer = undefined;
    const parts: string[] = [];
    if (writes > 0) parts.push(t("{count} writes", { count: writes }));
    if (rules > 0) parts.push(t("{count} rules fired", { count: rules }));
    if (routed > 0) parts.push(t("{count} values routed", { count: routed }));
    writes = 0;
    rules = 0;
    routed = 0;
    if (parts.length === 0) return;
    say(parts.join(" · "), HOLD_MS);
  };

  const schedule = (): void => {
    if (timer !== undefined) return;
    timer = setTimeout(flush, WINDOW_MS);
  };

  const offs = [
    kernel.bus.on("audit:write", () => {
      writes += 1;
      schedule();
    }),
    kernel.bus.on("rule:fired", () => {
      rules += 1;
      schedule();
    }),
    kernel.bus.on("pipe:data", () => {
      routed += 1;
      schedule();
    }),
  ];

  return () => {
    for (const off of offs) off();
    if (timer !== undefined) clearTimeout(timer);
  };
}
