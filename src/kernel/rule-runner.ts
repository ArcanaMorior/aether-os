/**
 * The rule runner.
 *
 * Attached to the bus after boot, like the live recipes: nothing on the first
 * paint depends on a decision engine.
 *
 * Safety is not an afterthought here — a rule that fires on its own write is a
 * machine that eats itself, so there are three brakes: a per-rule cooldown, a
 * chain depth limit, and a budget of actions per minute across all rules. When a
 * brake engages the runner reports it instead of going quiet.
 */
import type { Kernel } from "./kernel";
import type { Rule, RuleAction, RuleContext, RuleEvent } from "./rules";
import { firstLine, matchesRule, renderTemplate } from "./rule-engine";

const CHAIN_LIMIT = 3;
const BUDGET_WINDOW_MS = 60_000;
const BUDGET_ACTIONS = 60;

interface RunnerState {
  depth: number;
  lastRunAt: Map<string, number>;
  windowStart: number;
  windowActions: number;
  /** Writes in flight, so a rule ignores its own output but others may react. */
  activeWrites: Array<{ path: string; ruleId: string }>;
}

export function attachRules(kernel: Kernel): () => void {
  const state: RunnerState = {
    depth: 0,
    lastRunAt: new Map(),
    windowStart: 0,
    windowActions: 0,
    activeWrites: [],
  };

  const budgetLeft = (now: number): boolean => {
    if (now - state.windowStart > BUDGET_WINDOW_MS) {
      state.windowStart = now;
      state.windowActions = 0;
    }
    return state.windowActions < BUDGET_ACTIONS;
  };

  const runAction = (rule: Rule, action: RuleAction, context: RuleContext): void => {
    switch (action.kind) {
      case "append": {
        const allowed = kernel.capabilities.check(`rule:${rule.name}`, action.path);
        if (!allowed.ok) {
          kernel.notify(`Rule "${rule.name}" blocked: ${allowed.reason}.`, "warn");
          return;
        }
        const text = renderTemplate(action.template, context);
        const existing = kernel.fs.exists(action.path) ? kernel.fs.read(action.path) : "";
        const separator = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
        state.activeWrites.push({ path: action.path, ruleId: rule.id });
        try {
          kernel.fs.write(action.path, `${existing}${separator}${text}\n`, { createParents: true });
        } finally {
          state.activeWrites.pop();
        }
        return;
      }
      case "write": {
        const allowed = kernel.capabilities.check(`rule:${rule.name}`, action.path);
        if (!allowed.ok) {
          kernel.notify(`Rule "${rule.name}" blocked: ${allowed.reason}.`, "warn");
          return;
        }
        state.activeWrites.push({ path: action.path, ruleId: rule.id });
        try {
          kernel.fs.write(action.path, renderTemplate(action.template, context), { createParents: true });
        } finally {
          state.activeWrites.pop();
        }
        return;
      }
      case "notify":
        kernel.notify(renderTemplate(action.template, context), "info");
        return;
      case "run-recipe": {
        const recipe = kernel.recipes.find(action.recipe);
        if (!recipe) {
          kernel.notify(`Rule "${rule.name}": recipe "${action.recipe}" is missing.`, "warn");
          return;
        }
        const result = kernel.recipes.run(recipe.id, kernel.pipes);
        if (!result.ok) kernel.notify(`Rule "${rule.name}": ${result.error ?? "recipe failed"}`, "warn");
        return;
      }
      default:
        return;
    }
  };

  const fire = (rule: Rule, context: RuleContext): void => {
    const now = kernel.time();
    if (state.depth >= CHAIN_LIMIT) {
      kernel.notify(`Rule "${rule.name}" skipped: chain limit reached.`, "warn");
      return;
    }
    const last = state.lastRunAt.get(rule.id) ?? 0;
    if (now - last < rule.cooldownMs) return;
    if (!budgetLeft(now)) {
      kernel.notify("Rules paused: 60 actions in a minute. Check for a loop.", "warn");
      return;
    }

    state.lastRunAt.set(rule.id, now);
    state.depth += 1;
    try {
      const parentId = kernel.lastAuditId() ?? undefined;
      for (const action of rule.actions) {
        state.windowActions += 1;
        try {
          // The write is attributed to the rule, and it points at the change
          // that fired it: that link is the genealogy.
          kernel.withCause({ source: "rule", name: rule.name, parentId }, () =>
            runAction(rule, action, context),
          );
        } catch (error) {
          kernel.notify(`Rule "${rule.name}" failed: ${(error as Error).message}`, "error");
        }
      }
      kernel.recordRuleFired(rule, context);
    } finally {
      state.depth -= 1;
    }
  };

  const evaluate = (event: RuleEvent, context: Omit<RuleContext, "event" | "at">): void => {
    const rules = kernel.rules.enabledRules();
    if (rules.length === 0) return;
    const full: RuleContext = { ...context, event, at: kernel.time() };
    for (const rule of rules) {
      // A rule never fires on *its own* write — but another rule may, and that
      // is how one rule chains into the next (the chain limit and the budget
      // stop a two-rule ping-pong).
      if (context.path && state.activeWrites.some((write) => write.path === context.path && write.ruleId === rule.id)) {
        continue;
      }
      if (!matchesRule(rule.when, full)) continue;
      fire(rule, full);
    }
  };

  const offs = [
    kernel.bus.on("fs:change", (change) => {
      let text = "";
      if (change.type !== "delete") {
        try {
          text = kernel.fs.read(change.path);
        } catch {
          text = "";
        }
      }
      evaluate("fs:change", { path: change.path, change: change.type, text });
    }),
    kernel.bus.on("pipe:data", ({ envelope }) => {
      const value = typeof envelope.value === "string" ? envelope.value : envelope.preview;
      evaluate("pipe:data", {
        app: envelope.fromApp,
        text: firstLine(value, 400),
        value,
      });
    }),
    kernel.bus.on("process:spawn", ({ process }) => {
      evaluate("process:spawn", { app: process.appId, text: process.name, path: undefined });
    }),
    kernel.bus.on("process:close", ({ appId }) => {
      evaluate("process:close", { app: appId, text: appId, path: undefined });
    }),
    kernel.bus.on("settings:change", (settings) => {
      evaluate("settings:change", { text: `${settings.theme} ${settings.accent} ${settings.mode}` });
    }),
  ];

  return () => {
    for (const off of offs) off();
  };
}
