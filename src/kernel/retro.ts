/**
 * Retroactive rules: run a rule against the past before trusting it with the
 * future.
 *
 * Every automation system asks you to believe. This one can answer instead,
 * because the timeline already holds the changes: replay them through the rule's
 * condition and report what it *would* have done — including the damage nobody
 * thinks about, an append that would have duplicated the same line forty times.
 */
import type { ReplayedChange } from "./history";
import type { Rule, RuleWhen } from "./rules";
import { firstLine, matchesPath, renderTemplate } from "./rule-engine";

export interface RetroMatch {
  index: number;
  at: number;
  label: string;
  path: string;
  /** The line the condition matched, for the report. */
  evidence: string;
  action: string;
  /** What the action would have written. */
  payload: string;
  /** A previous match with identical payload — the duplicate a rule can breed. */
  duplicateOf: number | null;
}

export interface RetroReport {
  rule: string;
  states: number;
  changes: number;
  considered: number;
  matches: RetroMatch[];
  wouldWrite: number;
  duplicates: number;
  /** Plain-language findings, worst first. */
  risks: string[];
}

/** Does a past change satisfy this rule's condition? */
export function matchesChange(when: RuleWhen, change: ReplayedChange): boolean {
  if (when.on !== "fs:change") return false;
  if (when.change && change.kind !== when.change) {
    // `update` covers creation, exactly as it does live.
    const same = change.kind === when.change || (when.change === "update" && change.kind === "create");
    if (!same) return false;
  }
  if (!matchesPath(when.path, change.path)) return false;
  if (when.contains && !change.text.toLowerCase().includes(when.contains.toLowerCase())) return false;
  return true;
}

/** The line that contains the trigger, for the report to quote. */
function evidenceFor(change: ReplayedChange, needle: string | undefined): string {
  if (!needle) return firstLine(change.text);
  const wanted = needle.toLowerCase();
  for (const line of change.text.split("\n")) {
    if (line.toLowerCase().includes(wanted)) return line.trim().slice(0, 160);
  }
  return firstLine(change.text);
}

export function dryRunRule(rule: Rule, changes: ReplayedChange[]): RetroReport {
  const matches: RetroMatch[] = [];
  const seenPayload = new Map<string, number>();
  let wouldWrite = 0;
  let duplicates = 0;
  let considered = 0;

  for (const change of changes) {
    if (change.nodeKind !== "file") continue;
    considered += 1;
    if (!matchesChange(rule.when, change)) continue;

    const evidence = evidenceFor(change, rule.when.contains);
    for (const action of rule.actions) {
      const path = action.kind === "append" || action.kind === "write" ? action.path : change.path;
      const template =
        action.kind === "append" || action.kind === "write" || action.kind === "notify" ? action.template : "";
      const payload =
        action.kind === "run-recipe"
          ? `run ${action.recipe}`
          : renderTemplate(template, {
              event: "fs:change",
              path: change.path,
              text: evidence,
              change: change.kind,
              at: change.at,
            });

      const dedupeKey = `${action.kind}:${path}:${payload}`;
      const previous = seenPayload.get(dedupeKey);
      if (previous !== undefined) duplicates += 1;
      else seenPayload.set(dedupeKey, change.index);

      if (action.kind === "append" || action.kind === "write" || action.kind === "run-recipe") wouldWrite += 1;

      matches.push({
        index: change.index,
        at: change.at,
        label: change.label,
        path: change.path,
        evidence,
        action: `${action.kind} → ${path}`,
        payload,
        duplicateOf: previous ?? null,
      });
    }
  }

  const risks: string[] = [];
  if (duplicates > 0) {
    risks.push(`${duplicates} duplicate write(s): the same content would land in the same place more than once.`);
  }
  const touched = new Set(matches.map((match) => match.action.split(" → ")[1]));
  if (touched.size === 1 && matches.length > 8) {
    risks.push(`${matches.length} writes into a single file: consider a rule that updates a view instead.`);
  }
  if (matches.length === 0) risks.push("No past change matches: the condition may be narrower than you think.");
  if (rule.actions.some((action) => action.kind === "append") && duplicates === 0 && matches.length > 0) {
    risks.push("Appends are the safest action to replay: nothing is overwritten.");
  }

  return {
    rule: rule.name,
    states: new Set(changes.map((change) => change.index)).size,
    changes: changes.length,
    considered,
    matches,
    wouldWrite,
    duplicates,
    risks,
  };
}
