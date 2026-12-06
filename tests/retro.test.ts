import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { dryRunRule, matchesChange } from "../src/kernel/retro";
import type { ReplayedChange } from "../src/kernel/history";
import type { Rule } from "../src/kernel/rules";

const rule = (over: Partial<Rule> = {}): Rule => ({
  id: "r1",
  name: "Oggi",
  enabled: false,
  when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
  actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
  cooldownMs: 1000,
  createdAt: 0,
  ...over,
});

const change = (over: Partial<ReplayedChange> = {}): ReplayedChange => ({
  index: 1,
  at: 1_000,
  label: "Edited /notes/a.md",
  kind: "update",
  path: "/notes/a.md",
  text: "- [ ] tetto #oggi\n",
  nodeKind: "file",
  ...over,
});

describe("retroactive matching", () => {
  it("treats a creation as an update, like the live runner", () => {
    const when = { on: "fs:change" as const, change: "update" as const, path: "/notes/**" };
    expect(matchesChange(when, change({ kind: "create" }))).toBe(true);
    expect(matchesChange(when, change({ kind: "delete" }))).toBe(false);
  });

  it("respects path and text", () => {
    expect(matchesChange(rule().when, change({ path: "/projects/a.md" }))).toBe(false);
    expect(matchesChange(rule().when, change({ text: "niente" }))).toBe(false);
    expect(matchesChange(rule().when, change())).toBe(true);
  });
});

describe("dry run over the past", () => {
  it("reports what the rule would have written, and where", () => {
    const report = dryRunRule(rule(), [change(), change({ index: 2, text: "altro #oggi" })]);
    expect(report.matches).toHaveLength(2);
    expect(report.wouldWrite).toBe(2);
    expect(report.matches[0]?.payload).toBe("- - [ ] tetto #oggi");
    expect(report.matches[0]?.action).toBe("append → /notes/Oggi.md");
    expect(report.states).toBe(2);
  });

  it("catches the damage: identical writes repeated", () => {
    const same = { text: "tetto #oggi\n" };
    const report = dryRunRule(rule(), [
      change({ index: 1, ...same }),
      change({ index: 2, ...same }),
      change({ index: 3, ...same }),
    ]);
    expect(report.matches).toHaveLength(3);
    expect(report.duplicates).toBe(2);
    expect(report.matches[1]?.duplicateOf).toBe(1);
    expect(report.risks.some((risk) => risk.includes("duplicate"))).toBe(true);
  });

  it("says so when nothing would have matched", () => {
    const report = dryRunRule(rule(), [change({ text: "niente da fare" })]);
    expect(report.matches).toEqual([]);
    expect(report.risks.some((risk) => risk.includes("No past change matches"))).toBe(true);
  });

  it("ignores directories", () => {
    const report = dryRunRule(rule(), [change({ nodeKind: "dir", path: "/notes" })]);
    expect(report.matches).toEqual([]);
  });
});

describe("replaying a real timeline", () => {
  it("resolves paths for creates, updates and deletes", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Retro.md", "# Retro\n\n- [ ] primo #oggi\n", { createParents: true });
    kernel.history.flush();
    kernel.fs.write("/notes/Retro.md", "# Retro\n\n- [ ] primo #oggi\n- [ ] secondo #oggi\n");
    kernel.history.flush();

    const changes = kernel.history.changes();
    const retro = changes.filter((item) => item.path === "/notes/Retro.md");
    expect(retro.length).toBeGreaterThanOrEqual(2);
    expect(retro[0]?.kind).toBe("create");
    expect(retro.at(-1)?.text).toContain("secondo");

    // And the dry run over real history finds both moments.
    const report = dryRunRule(rule(), changes);
    expect(report.matches.length).toBeGreaterThanOrEqual(2);
    expect(report.matches[0]?.path).toBe("/notes/Retro.md");
  });
});
