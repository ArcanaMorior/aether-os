/**
 * Lazy entries for the overlays: pipeboard, time travel, keymap, presets.
 *
 * They are dialogs, not furniture — nothing on screen needs them until a
 * shortcut is pressed, so their code is loaded on first use instead of at boot.
 * This is the zero-bloat rule applied where it actually pays: the entry bundle.
 *
 * Every one of them goes through `openLazily`, because a lazy chunk can be gone:
 * after a deploy a service worker may still serve the previous `index.html` while
 * the chunk it references has been replaced on the server. A `void import(...)`
 * with no catch turns that into nothing at all — a shortcut that does nothing is
 * indistinguishable from a feature that does not exist. It now says so.
 */
import type { AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import type { ShortcutBinding } from "@/kernel/shortcuts";
import { t } from "@/shared/i18n";

async function openLazily(
  name: string,
  notify: (message: string) => void,
  load: () => Promise<() => void>,
): Promise<void> {
  try {
    const open = await load();
    open();
  } catch (error) {
    notify(
      t("{name} could not be opened: the app may have updated in another tab. Reload the page.", {
        name,
      }),
    );
    // The console keeps the reason: a person gets the actionable sentence, a
    // developer gets the stack.
    console.error(`[aether] could not open ${name}`, error);
  }
}

export function openPipeboardLazy(kernel: Kernel): Promise<void> {
  return openLazily(t("Pipes"), (message) => kernel.notify(message, "error"), async () => {
    const { openPipeboard } = await import("./pipeboard");
    return () => openPipeboard(kernel);
  });
}

export function openTimelineLazy(kernel: Kernel): Promise<void> {
  return openLazily(t("Time travel"), (message) => kernel.notify(message, "error"), async () => {
    const { openTimeline } = await import("./timeline");
    return () => openTimeline(kernel);
  });
}

export function openKeymapLazy(options: {
  shortcuts: ShortcutBinding[];
  apps: AppDefinition[];
  /** The keymap has no kernel of its own: the caller decides where a failure goes. */
  notify: (message: string) => void;
}): Promise<void> {
  return openLazily(t("Keymap"), options.notify, async () => {
    const { openHelp } = await import("./help-dialog");
    return () => openHelp(options);
  });
}

/** The preset picker. Its content chunks are lazy on their own. */
export function openPresetsLazy(kernel: Kernel, focus?: string): Promise<void> {
  return openLazily(t("Presets"), (message) => kernel.notify(message, "error"), async () => {
    const { openPresets } = await import("./presets");
    return () => openPresets(kernel, { focus });
  });
}
