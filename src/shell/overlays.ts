/**
 * Lazy entries for the overlays: pipeboard, time travel, keymap.
 *
 * They are dialogs, not furniture — nothing on screen needs them until a
 * shortcut is pressed, so their code is loaded on first use instead of at boot.
 * This is the zero-bloat rule applied where it actually pays: the entry bundle.
 */
import type { AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import type { ShortcutBinding } from "@/kernel/shortcuts";

export async function openPipeboardLazy(kernel: Kernel): Promise<void> {
  const { openPipeboard } = await import("./pipeboard");
  openPipeboard(kernel);
}

export async function openTimelineLazy(kernel: Kernel): Promise<void> {
  const { openTimeline } = await import("./timeline");
  openTimeline(kernel);
}

export async function openKeymapLazy(options: {
  shortcuts: ShortcutBinding[];
  apps: AppDefinition[];
}): Promise<void> {
  const { openHelp } = await import("./help-dialog");
  openHelp(options);
}
