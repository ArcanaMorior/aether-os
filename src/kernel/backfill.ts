/**
 * Backfill: apply a rule to the past, on a branch.
 *
 * `whatif` answers "what would this rule have done". This does the next thing:
 * it writes that answer — but into a **new branch**, one write per past match,
 * skipping anything that would be a duplicate. The main branch is untouched, so
 * the decision stays reversible and comparable, which is the whole point of
 * having branches.
 *
 * It is the one place where the past is not only readable but *adoptable*: the
 * forty tasks you did not collect are collected, once, without the duplicates
 * that made you avoid the automation in the first place.
 */
import type { Kernel } from "./kernel";
import type { ReplayedChange } from "./history";
import type { Rule } from "./rules";
import { dryRunRule } from "./retro";

export interface BackfillStep {
  index: number;
  at: number;
  path: string;
  payload: string;
  duplicate: boolean;
  blocked: boolean;
}

export interface BackfillPlan {
  rule: string;
  ruleId: string;
  steps: BackfillStep[];
  writes: number;
  duplicates: number;
  blocked: number;
}

export interface BackfillResult {
  ok: boolean;
  error?: string;
  branch?: string;
  written?: number;
  duplicates?: number;
  blocked?: number;
}

export interface PlanDeps {
  /** Current content of a path ("" when it does not exist). */
  read: (path: string) => string;
  /** Capability check for a rule writing to a path. */
  allowed: (path: string) => boolean;
}

/**
 * Turns a dry run into a list of concrete steps, with duplicates marked: a line
 * that is already in the file will not be appended again.
 */
export function planBackfill(rule: Rule, changes: ReplayedChange[], deps: PlanDeps): BackfillPlan {
  const report = dryRunRule(rule, changes);
  const steps: BackfillStep[] = [];
  let writes = 0;
  let duplicates = 0;
  let blocked = 0;

  for (const match of report.matches) {
    const target = match.action.slice(match.action.indexOf(" → ") + 3) || match.path;
    const allowed = deps.allowed(target);
    const existing = allowed ? deps.read(target) : "";
    const payload = match.payload;
    // A duplicate is the same line already present: the reason people stop
    // trusting automations that run twice.
    const duplicate = allowed && payload.length > 0 && existing.split("\n").some((line) => line.trim() === payload.trim());
    if (duplicate) duplicates += 1;
    else if (allowed) writes += 1;
    else blocked += 1;
    steps.push({ index: match.index, at: match.at, path: target, payload, duplicate, blocked: !allowed });
  }

  return { rule: rule.name, ruleId: rule.id, steps, writes, duplicates, blocked };
}

/** Writes the plan into a new branch and leaves the current one alone. */
export function applyBackfill(kernel: Kernel, ruleId: string): BackfillResult {
  const rule = kernel.rules.get(ruleId);
  if (!rule) return { ok: false, error: "Unknown rule." };

  // Commit the debounced edits first: the plan must see the files as they are,
  // and the fork must start from them, or the last few seconds of work vanish.
  kernel.history.flush();
  const changes = kernel.history.changes();
  const plan = planBackfill(rule, changes, {
    read: (path) => (kernel.fs.exists(path) ? kernel.fs.read(path) : ""),
    allowed: (path) => kernel.capabilities.check(`rule:${rule.name}`, path).ok,
  });

  if (plan.writes === 0) {
    // One reason, spelled out — a chain of ternaries reads like a guess.
    let error = "Nothing to backfill: no past change matched.";
    if (plan.duplicates > 0) error = "Nothing to backfill: every line is already there.";
    else if (plan.blocked > 0) error = "Nothing to backfill: the rule is not allowed to write those paths.";
    return { ok: false, error };
  }

  const branch = kernel.history.fork(`backfill · ${rule.name}`);
  if (!branch) return { ok: false, error: "Could not create the branch." };

  let written = 0;
  for (const step of plan.steps) {
    if (step.duplicate || step.blocked) continue;
    kernel.withCause({ source: "rule", name: `${rule.name} (backfill)` }, () => {
      const existing = kernel.fs.exists(step.path) ? kernel.fs.read(step.path) : "";
      const separator = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
      kernel.fs.write(step.path, `${existing}${separator}${step.payload}\n`, { createParents: true });
    });
    written += 1;
  }

  kernel.history.flush();
  return { ok: true, branch, written, duplicates: plan.duplicates, blocked: plan.blocked };
}
