/**
 * Lazy entries for the overlays: pipeboard, time travel, keymap, presets.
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

/**
 * The preset picker. Its content chunks are lazy on their own, so opening the
 * dialog costs the dialog and nothing else.
 */
export async function openPresetsLazy(kernel: Kernel, focus?: string): Promise<void> {
  const { openPresets } = await import("./presets");
  openPresets(kernel, { focus });
}
