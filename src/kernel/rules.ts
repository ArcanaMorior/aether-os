/**
 * Rules: the step from dataflow to decisions.
 *
 * A flow moves data; a rule decides. `when a file under /notes changes and its
 * text contains "#oggi" then append "- [ ] <title>" to /notes/Oggi.md` is not a
 * macro and not a script: it is a small, inspectable predicate and a small,
 * bounded action, stored in the workspace next to the recipes.
 *
 * Everything here is pure — matching, templating, guards — so a rule can be
 * tested without a kernel, a DOM or a clock.
 */
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";
import { uid } from "@/shared/util";

export const RULES_PATH = "/system/rules.json";

export type RuleEvent = "fs:change" | "pipe:data" | "process:spawn" | "process:close" | "settings:change";

export interface RuleWhen {
  on: RuleEvent;
  /** Absolute path pattern, `*` matches one segment and `**` any tail. */
  path?: string;
  /** Case-insensitive substring of the event text. */
  contains?: string;
  /** For fs:change only. */
  change?: "create" | "update" | "delete" | "move";
  /** For pipe:data only: the source app id. */
  fromApp?: string;
}

export type RuleAction =
  | { kind: "append"; path: string; template: string }
  | { kind: "write"; path: string; template: string }
  | { kind: "notify"; template: string }
  | { kind: "run-recipe"; recipe: string };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  when: RuleWhen;
  actions: RuleAction[];
  /** Minimum gap between two runs, in ms. Defaults to 1500. */
  cooldownMs: number;
  createdAt: number;
  /** How many times it fired, kept in memory by the runner, not persisted. */
}

export interface RuleInput {
  name?: string;
  when: RuleWhen;
  actions: RuleAction[];
  cooldownMs?: number;
}

export interface RuleContext {
  /** The event that triggered the rule. */
  event: RuleEvent;
  path?: string;
  change?: string;
  text?: string;
  app?: string;
  value?: string;
  at: number;
}

export interface FiredRule {
  id: string;
  name: string;
  at: number;
  actions: number;
}

const DEFAULT_COOLDOWN = 1500;

const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === "[object String]";
const MAX_ACTIONS = 4;

export function validateRule(input: RuleInput): string | null {
  if (!input.when || !isText(input.when.on)) return "A rule needs a trigger.";
  if (!Array.isArray(input.actions) || input.actions.length === 0) return "A rule needs an action.";
  if (input.actions.length > MAX_ACTIONS) return `A rule can have at most ${MAX_ACTIONS} actions.`;
  for (const action of input.actions) {
    if (action.kind === "append" || action.kind === "write") {
      if (!action.path.startsWith("/")) return "Action paths must be absolute.";
      if (!action.template.trim()) return "An action needs something to write.";
    }
    if (action.kind === "notify" && !action.template.trim()) return "A notification needs text.";
    if (action.kind === "run-recipe" && !action.recipe.trim()) return "Name the recipe to run.";
  }
  return null;
}

export class RuleBook {
  private rules = new Map<string, Rule>();

  constructor(
    private readonly fs: VirtualFileSystem,
    private readonly onChange: () => void = () => undefined,
  ) {}

  list(): Rule[] {
    return [...this.rules.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  get(id: string): Rule | undefined {
    return this.rules.get(id);
  }

  enabledRules(): Rule[] {
    return this.list().filter((rule) => rule.enabled);
  }

  save(input: RuleInput): Rule | string {
    const error = validateRule(input);
    if (error) return error;
    const name = (input.name ?? "").trim() || this.suggestName(input);
    const existing = this.list().find((rule) => rule.name.toLowerCase() === name.toLowerCase());
    const rule: Rule = {
      id: existing?.id ?? uid("rule"),
      name,
      enabled: existing?.enabled ?? true,
      when: { ...input.when },
      actions: input.actions.map((action) => ({ ...action })),
      cooldownMs: Math.max(250, Math.min(60_000, input.cooldownMs ?? DEFAULT_COOLDOWN)),
      createdAt: existing?.createdAt ?? Date.now(),
    };
    this.rules.set(rule.id, rule);
    this.persist();
    this.onChange();
    return rule;
  }

  remove(id: string): boolean {
    const removed = this.rules.delete(id);
    if (removed) {
      this.persist();
      this.onChange();
    }
    return removed;
  }

  setEnabled(id: string, enabled: boolean): boolean {
    const rule = this.rules.get(id);
    if (!rule) return false;
    rule.enabled = enabled;
    this.persist();
    this.onChange();
    return true;
  }

  load(): void {
    this.rules.clear();
    if (!this.fs.exists(RULES_PATH)) {
      this.onChange();
      return;
    }
    try {
      const parsed: unknown = JSON.parse(this.fs.read(RULES_PATH));
      if (Array.isArray(parsed)) {
        for (const item of parsed as Array<Rule | null>) {
          if (isRule(item)) this.rules.set(item.id, item);
        }
      }
    } catch (error) {
      logWarn("[aether] rules could not be read", error);
    }
    this.onChange();
  }

  private suggestName(input: RuleInput): string {
    const base = `${input.when.path ?? input.when.on} → ${input.actions[0]?.kind ?? "action"}`;
    if (!this.list().some((rule) => rule.name === base)) return base;
    for (let n = 2; n < 100; n += 1) {
      const candidate = `${base} #${n}`;
      if (!this.list().some((rule) => rule.name === candidate)) return candidate;
    }
    return `${base} #${Date.now()}`;
  }

  private persist(): void {
    try {
      this.fs.write(RULES_PATH, JSON.stringify(this.list(), null, 2), { createParents: true });
    } catch (error) {
      logWarn("[aether] rules could not be saved", error);
    }
  }
}

function isRule(value: Rule | null): value is Rule {
  if (!value) return false;
  return (
    isText(value.id) &&
    isText(value.name) &&
    Array.isArray(value.actions) &&
    !!value.when &&
    Object.prototype.toString.call(value.when) === "[object Object]"
  );
}
