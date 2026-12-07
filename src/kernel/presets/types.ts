/**
 * Presets: a workspace built for a kind of work.
 *
 * A preset is *content*, never code. It writes files, pins lenses and, when a
 * decision is genuinely the point, declares a quiet rule. That constraint is what
 * lets the system open to writers, teachers, researchers and security work
 * without growing the kernel or diluting the interface: the stage, the intent bar
 * and the four gestures stay the same, and only what is inside the workspace
 * changes.
 *
 * The contract lives in `docs/PRESETS.md`; the test in `tests/presets.test.ts`
 * enforces it (no new paths outside the workspace, no existing file clobbered,
 * summaries that match the real file lists).
 */
import type { LensKind } from "../lenses";
import type { RuleAction, RuleWhen } from "../rules";

/** One file a preset creates. Paths are absolute and inside the workspace. */
export interface PresetFile {
  path: string;
  content: string;
}

/** A query pinned to the stage as part of the preset. */
export interface PresetLens {
  name: string;
  query: string;
  kind?: LensKind;
  limit?: number;
}

/**
 * A rule the preset declares. Presets only ship rules that *report*: a notify,
 * or an append into a file outside the pattern being watched. A preset must
 * never be able to write into the tree that triggers it.
 */
export interface PresetRule {
  name: string;
  when: RuleWhen;
  actions: RuleAction[];
  cooldownMs?: number;
}

/** What the preset needs from the machine around it, stated before it is applied. */
export type PresetAssumption = "mount" | "bridge" | "terminal";

export type PresetId = "red-team" | "research" | "runbook" | "teaching";

export interface Preset {
  id: PresetId;
  /** English source strings: the shell renders them through `t()`. */
  title: string;
  summary: string;
  /** The one gesture that makes the preset pay off, in a single line. */
  firstMove: string;
  glyph: string;
  assumes: PresetAssumption[];
  files: PresetFile[];
  lenses?: PresetLens[];
  rules?: PresetRule[];
}

/**
 * Metadata available at boot without fetching any preset chunk: enough to list
 * the presets, show what they write and let a person decide.
 */
export interface PresetSummary {
  id: PresetId;
  title: string;
  summary: string;
  firstMove: string;
  glyph: string;
  assumes: PresetAssumption[];
  /** Absolute paths the preset creates. Kept equal to `files` by a test. */
  writes: string[];
  lensCount: number;
  ruleCount: number;
}

/** The book each preset writes into. Narrowed so `applyPreset` stays testable. */
export interface PresetTargets {
  fs: {
    exists: (path: string) => boolean;
    write: (path: string, content: string, options?: { createParents?: boolean }) => unknown;
  };
  lenses?: {
    find: (name: string) => { id: string } | undefined;
    save: (input: PresetLens) => unknown;
  };
  rules?: {
    list: () => Array<{ name: string }>;
    save: (input: PresetRule) => unknown;
  };
}

export interface PresetApplyResult {
  /** Files written, in the order the preset declares them. */
  created: string[];
  /** Paths left alone because something already lives there. */
  kept: string[];
  lensesAdded: number;
  lensesKept: number;
  rulesAdded: number;
  rulesKept: number;
}
