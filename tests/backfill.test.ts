import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { applyBackfill, planBackfill } from "../src/kernel/backfill";
import type { Rule } from "../src/kernel/rules";
import type { ReplayedChange } from "../src/kernel/history";

/**
 * Backfill is the one operation that *writes* the past — so the tests are about
 * what it refuses as much as what it writes: duplicates, blocked paths, and the
 * main branch staying untouched.
 */

const rule = (over: Partial<Rule> = {}): Rule => ({
  id: "r1",
  name: "Oggi",
  enabled: true,
  when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
  actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
  cooldownMs: 1000,
  createdAt: 0,
  ...over,
});

const change = (over: Partial<ReplayedChange> = {}): ReplayedChange => ({
  index: 1,
  at: 1_000,
  label: "Edited",
  kind: "update",
  path: "/notes/a.md",
  text: "- [ ] tetto #oggi",
  nodeKind: "file",
  ...over,
});

describe("planning a backfill", () => {
  const deps = (content = "") => ({
    read: () => content,
    allowed: () => true,
  });

  it("counts writes, skips what is already there", () => {
    const plan = planBackfill(rule(), [change(), change({ index: 2 })], deps());
    expect(plan.writes).toBe(2);
    expect(plan.duplicates).toBe(0);
  });

  it("marks the line that is already in the file as a duplicate", () => {
    const plan = planBackfill(rule(), [change()], deps("- - [ ] tetto #oggi\n"));
    expect(plan.writes).toBe(0);
    expect(plan.duplicates).toBe(1);
    expect(plan.steps[0]?.duplicate).toBe(true);
  });

  it("counts what the capabilities forbid instead of writing it", () => {
    const plan = planBackfill(rule(), [change()], { read: () => "", allowed: () => false });
    expect(plan.writes).toBe(0);
    expect(plan.blocked).toBe(1);
    expect(plan.steps[0]?.blocked).toBe(true);
  });
});

describe("applying a backfill", () => {
  function seed(): { kernel: Kernel; ruleId: string } {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Tetto.md", "- [ ] tetto #oggi\n", { createParents: true });
    kernel.history.flush();
    kernel.fs.write("/notes/Tetto2.md", "- [ ] altro #oggi\n", { createParents: true });
    kernel.history.flush();
    const saved = kernel.rules.save({
      name: "Oggi",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });
    if (typeof saved === "string") throw new Error(saved);
    return { kernel, ruleId: saved.id };
  }

  it("writes one line per past match, into a new branch", () => {
    const { kernel, ruleId } = seed();
    const mainBefore = kernel.fs.exists("/notes/Oggi.md");
    expect(mainBefore).toBe(false);

    const result = applyBackfill(kernel, ruleId);
    expect(result.ok).toBe(true);
    expect(result.written).toBeGreaterThanOrEqual(2);

    const content = kernel.fs.read("/notes/Oggi.md");
    expect(content).toContain("tetto #oggi");
    expect(content).toContain("altro #oggi");

    // The main branch is still the one without the inbox.
    const branches = kernel.history.branchesSummary();
    expect(branches).toHaveLength(2);
    const main = branches.find((branch) => !branch.active);
    expect(main).toBeDefined();
    expect(kernel.history.switchBranch(main?.id ?? "")).toBe(true);
    expect(kernel.fs.exists("/notes/Oggi.md")).toBe(false);
  });

  it("does not append a line that is already there", () => {
    const { kernel, ruleId } = seed();
    kernel.fs.write("/notes/Oggi.md", "- - [ ] tetto #oggi\n", { createParents: true });
    const result = applyBackfill(kernel, ruleId);
    expect(result.ok).toBe(true);
    expect(result.duplicates).toBeGreaterThanOrEqual(1);
    // No line is ever written twice: the pre-existing one was skipped, and the
    // only other line comes from a different match (the inbox file itself).
    const lines = kernel.fs.read("/notes/Oggi.md").split("\n").filter(Boolean);
    const counts = new Map<string, number>();
    for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
    expect([...counts.values()].every((count) => count === 1)).toBe(true);
  });

  it("refuses when the rule may not write, and writes nothing", () => {
    const { kernel, ruleId } = seed();
    kernel.capabilities.save({ allow: { "rule:Oggi": ["/elsewhere/**"] }, openByDefault: false });
    const result = applyBackfill(kernel, ruleId);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not allowed");
    expect(kernel.fs.exists("/notes/Oggi.md")).toBe(false);
    expect(kernel.history.branchesSummary()).toHaveLength(1);
  });

  it("attributes the backfilled writes to the rule in the audit", () => {
    const { kernel, ruleId } = seed();
    applyBackfill(kernel, ruleId);
    const causes = kernel.audit.recent(30).filter((entry) => entry.path === "/notes/Oggi.md");
    expect(causes.length).toBeGreaterThan(0);
    expect(causes[0]?.cause.source).toBe("rule");
    expect(causes[0]?.cause.name).toContain("backfill");
  });
});
