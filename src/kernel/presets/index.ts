/**
 * The preset catalog.
 *
 * The boot path carries the *ids* and the loaders, nothing else. Everything a
 * card needs — titles, the paths it writes, the lens labels — lives in the
 * preset's own chunk, which is fetched when the picker opens or the first screen
 * asks for it. Two reasons, both learned the hard way:
 *
 * 1. **The entry stays small.** A catalog of duplicated titles and one-line
 *    promises costs about a kilobyte of gzipped entry for information that is
 *    already sitting in the chunks.
 * 2. **The content cannot drift from its description.** A summary that has to be
 *    kept in sync by a test is a summary that will be wrong. The card reads the
 *    real file list, so "what it writes" is true by construction.
 */
import type { Preset, PresetId } from "./types";

export type {
  Preset,
  PresetApplyResult,
  PresetAssumption,
  PresetFile,
  PresetId,
  PresetLens,
  PresetRule,
  PresetTargets,
} from "./types";
export { applyPreset, presetEntry } from "./apply";

/** Order is editorial: the two narrow, technical ones first, then the broad. */
export const PRESET_IDS: readonly PresetId[] = ["red-team", "research", "runbook", "teaching"];

export function isPresetId(value: string): value is PresetId {
  return (PRESET_IDS as readonly string[]).includes(value);
}

const LOADERS: Record<PresetId, () => Promise<Preset>> = {
  "red-team": () => import("./red-team").then((module) => module.redTeam),
  research: () => import("./research").then((module) => module.research),
  runbook: () => import("./runbook").then((module) => module.runbook),
  teaching: () => import("./teaching").then((module) => module.teaching),
};

/** Fetches one preset's content. Unknown ids resolve to null, never to a throw. */
export async function loadPreset(id: string): Promise<Preset | null> {
  const wanted = id.trim().toLowerCase();
  if (!isPresetId(wanted)) return null;
  return LOADERS[wanted]();
}

/** Fetches the whole catalog, in catalog order. */
export async function loadAllPresets(): Promise<Preset[]> {
  const loaded = await Promise.all(PRESET_IDS.map((id) => LOADERS[id]()));
  return loaded;
}
