/**
 * The senses: what the workspace notices without being asked.
 *
 * The repository already has four *powers* — ask, explain, compose, act — and
 * they are verbs: things you do. These are the other half, and they are senses:
 * things the system does to you, quietly, because it remembers everything.
 *
 * None of them adds state, none of them guesses with a model, and none of them
 * writes without a click. Each one is only possible because the kernel already
 * keeps the timeline, the index, the link graph and the audit — so a sense is
 * never a trick, it is a lookup with good timing.
 *
 * - **receipts** — the console says what the kernel just did (`receipts.ts`)
 * - **recall** — a fragment you deleted is still findable, with its date
 * - **resume** — the desktop comes back where you left it, per window
 * - **impact** — what depends on a path, before you delete it
 * - **forecast** — a `Continue` line for what this hour usually means. It lives
 *   in `shell/habits.ts`, in the entry, because it has to answer synchronously
 *   inside the intent bar's empty state.
 *
 * The sixth, **directives** (`#watch` in a note becomes a live lens), is attached
 * from `main.ts`: a rule about files is kernel business, so it lives in
 * `kernel/watch.ts` and never in here.
 */
import type { Kernel } from "@/kernel/kernel";
import { impactOf } from "@/kernel/impact";
import { t } from "@/shared/i18n";
import type { BarSenses } from "../command-bar";
import { forecastSource, observeIntent } from "./habits";
import { attachRecall } from "./recall";
import { attachReceipts } from "./receipts";
import { restoreDesktop, trackDesktop } from "./resume";

export interface PresenceHooks {
  /** Writes a receipt into the console line. */
  say: (text: string, holdMs?: number) => void;
  /** Hands the bar its two senses: what this hour means, and what just ran. */
  setSenses: (senses: BarSenses) => void;
}

/** `impact <path>`: the forward twin of `why`. */
function registerImpactIntent(kernel: Kernel): () => void {
  return kernel.intents.register({
    id: "workspace:impact",
    title: t("What depends on this"),
    detail: t("Links, rules, lenses and recipes that point at a path"),
    group: "Workspace",
    glyph: "link",
    keywords: ["impact", "delete", "breaks", "depend", "consequences", "before"],
    prefix: "impact",
    priority: 30,
    run: (arg) => {
      const raw = arg.trim();
      if (!raw) {
        kernel.notify(t("Use “impact /notes/Your note.md”."), "warn");
        return;
      }
      const candidates = raw.startsWith("/") ? [raw] : [`/notes/${raw}`, raw];
      const path = candidates.find((candidate) => kernel.fs.exists(candidate));
      if (!path) {
        kernel.notify(t("No such path: {path}", { path: raw }), "warn");
        return;
      }
      const impact = impactOf(path, {
        index: kernel.index,
        rules: kernel.rules,
        lenses: kernel.lenses,
        recipes: kernel.recipes,
      });
      if (impact.total === 0) {
        kernel.notify(t("Nothing here depends on {path}.", { path }), "info");
        return;
      }
      const named = [
        ...impact.inbound,
        ...impact.rules,
        ...impact.lenses,
        ...impact.recipes,
      ].slice(0, 3);
      kernel.notify(
        t("{count} things depend on {path}: {list}", {
          count: impact.total,
          path,
          list: named.join(", "),
        }),
        "warn",
      );
    },
  });
}

export function attachPresence(kernel: Kernel, hooks: PresenceHooks): () => void {
  const offReceipts = attachReceipts(kernel, hooks.say);
  hooks.setSenses({ forecast: forecastSource(), observe: observeIntent });
  const offRecall = attachRecall(kernel);
  const offIntent = registerImpactIntent(kernel);

  // Restore **before** tracking, and this order is the whole feature: at boot a
  // module mounts and publishes its own state (Notes opens its first note when it
  // was given no path), so tracking first would write the boot state over the
  // record we are about to read — and "where I was" would be "where it started".
  const resumed = restoreDesktop(kernel);
  const offTrack = trackDesktop(kernel);
  if (resumed) {
    const app = kernel.getApp(resumed);
    hooks.say(t("Back where you were · {name}", { name: app?.name ?? resumed }), 3_200);
  }

  return () => {
    offReceipts();
    offRecall();
    offIntent();
    offTrack();
  };
}
