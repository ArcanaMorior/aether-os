/**
 * Applying a preset.
 *
 * Pure enough to test without a kernel: it takes the filesystem and the two
 * books and reports what happened. Two rules make it safe to run on a workspace
 * that already has work in it:
 *
 * 1. **Nothing is overwritten.** A path that already exists is *kept* and
 *    reported. A preset adds a room to the house; it does not redecorate.
 * 2. **Nothing is deleted.** There is no "replace" mode. Resetting the workspace
 *    stays a separate, explicitly destructive action.
 */
import type { Preset, PresetApplyResult, PresetTargets } from "./types";

export function applyPreset(preset: Preset, targets: PresetTargets): PresetApplyResult {
  const result: PresetApplyResult = {
    created: [],
    kept: [],
    lensesAdded: 0,
    lensesKept: 0,
    rulesAdded: 0,
    rulesKept: 0,
  };

  for (const file of preset.files) {
    if (targets.fs.exists(file.path)) {
      result.kept.push(file.path);
      continue;
    }
    targets.fs.write(file.path, file.content, { createParents: true });
    result.created.push(file.path);
  }

  if (targets.lenses) {
    for (const lens of preset.lenses ?? []) {
      if (targets.lenses.find(lens.name)) {
        result.lensesKept += 1;
        continue;
      }
      const saved = targets.lenses.save(lens);
      if (typeof saved === "string") result.lensesKept += 1;
      else result.lensesAdded += 1;
    }
  }

  if (targets.rules) {
    const known = new Set(targets.rules.list().map((rule) => rule.name.toLowerCase()));
    for (const rule of preset.rules ?? []) {
      if (known.has(rule.name.toLowerCase())) {
        result.rulesKept += 1;
        continue;
      }
      const saved = targets.rules.save(rule);
      if (typeof saved === "string") result.rulesKept += 1;
      else {
        known.add(rule.name.toLowerCase());
        result.rulesAdded += 1;
      }
    }
  }

  return result;
}

/** The entry note of a preset: the first file it declares. */
export function presetEntry(preset: Preset): string | undefined {
  return preset.files[0]?.path;
}
