/**
 * Applying a preset, with the reporting that goes with it.
 *
 * Kept apart from the picker so the two callers that need it — the dialog and the
 * first-run screen — do not drag the dialog's DOM and CSS along with them.
 */
import type { Kernel } from "@/kernel/kernel";
import type { Preset, PresetApplyResult } from "@/kernel/presets";
import { t } from "@/shared/i18n";

export function applyPresetInto(
  kernel: Kernel,
  preset: Preset,
  options: { open?: boolean } = {},
): PresetApplyResult {
  const result = kernel.applyPreset(preset);
  const touched = result.created.length + result.lensesAdded + result.rulesAdded;
  if (touched === 0) {
    kernel.notify(
      t("{name} is already here: nothing was overwritten.", { name: t(preset.title) }),
      "warn",
    );
  } else {
    kernel.notify(
      t("{name}: {files} files, {lenses} lenses, {rules} rules.", {
        name: t(preset.title),
        files: result.created.length,
        lenses: result.lensesAdded,
        rules: result.rulesAdded,
      }),
      "success",
    );
  }
  if (options.open !== false) {
    const entry = preset.files[0]?.path;
    if (entry) kernel.launch("notes", { path: entry });
  }
  return result;
}
