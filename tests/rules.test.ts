import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { firstLine, matchesPath, matchesRule, renderTemplate } from "../src/kernel/rule-engine";
import { RULES_PATH, RuleBook, validateRule } from "../src/kernel/rules";
import { VirtualFileSystem } from "../src/kernel/vfs";

describe("rule matching", () => {
  it("matches path patterns the way people expect", () => {
    expect(matchesPath("/notes/**", "/notes/a/b.md")).toBe(true);
    expect(matchesPath("/notes/**", "/projects/a.md")).toBe(false);
    expect(matchesPath("/notes/*.md", "/notes/today.md")).toBe(true);
    expect(matchesPath("/notes/*.md", "/notes/sub/today.md")).toBe(false);
    expect(matchesPath("/notes/*.md", "/notes/a/b.md")).toBe(false);
    expect(matchesPath("/notes/today.md", "/notes/today.md")).toBe(true);
    expect(matchesPath(undefined, "/anything")).toBe(true);
    expect(matchesPath("/notes/**", undefined)).toBe(false);
  });

  it("requires the event kind, the text and the app to agree", () => {
    const when = { on: "fs:change" as const, change: "update" as const, path: "/notes/**", contains: "#oggi" };
    // The context must carry the change kind the rule asks about.
    const base = { event: "fs:change" as const, at: 1, change: "update" };
    expect(matchesRule(when, { ...base, path: "/notes/a.md", text: "ciao #OGGI" })).toBe(true);
    expect(matchesRule(when, { ...base, path: "/notes/a.md", text: "ciao" })).toBe(false);
    expect(matchesRule(when, { ...base, path: "/notes/a.md", change: "delete", text: "#oggi" })).toBe(false);
    expect(matchesRule(when, { ...base, path: "/data/a.md", text: "#oggi" })).toBe(false);
  });
});

describe("rule templating", () => {
  it("substitutes known fields and leaves unknown ones alone", () => {
    const context = { event: "fs:change" as const, at: Date.UTC(2026, 0, 2), path: "/notes/a.md", text: "hello" };
    expect(renderTemplate("- {text} ({path})", context)).toBe("- hello (/notes/a.md)");
    expect(renderTemplate("{nope} {app}", context)).toBe("{nope} ");
    expect(renderTemplate("{time}", context)).toBe("2026-01-02T00:00:00.000Z");
  });

  it("takes the first line as the inbox entry", () => {
    expect(firstLine("\n\n  # oggi: sistemare il tetto  \nseconda")).toBe("# oggi: sistemare il tetto");
    expect(firstLine("x".repeat(200)).length).toBe(120);
  });
});

describe("rule validation", () => {
  it("refuses a rule with no action or a relative path", () => {
    expect(validateRule({ when: { on: "fs:change" }, actions: [] })).toBe("A rule needs an action.");
    expect(
      validateRule({ when: { on: "fs:change" }, actions: [{ kind: "append", path: "notes/a.md", template: "x" }] }),
    ).toBe("Action paths must be absolute.");
    expect(
      validateRule({ when: { on: "fs:change" }, actions: [{ kind: "notify", template: "  " }] }),
    ).toBe("A notification needs text.");
    expect(validateRule({ when: { on: "fs:change" }, actions: [{ kind: "append", path: "/a.md", template: "x" }] })).toBeNull();
  });
});

describe("rule book", () => {
  function book(): { rules: RuleBook; fs: VirtualFileSystem } {
    const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
    return { rules: new RuleBook(fs), fs };
  }

  it("saves, persists and reloads", () => {
    const { rules, fs } = book();
    const saved = rules.save({
      name: "Oggi",
      when: { on: "fs:change", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });
    expect(typeof saved).not.toBe("string");

    const again = new RuleBook(fs);
    again.load();
    expect(again.list().map((rule) => rule.name)).toEqual(["Oggi"]);
    expect(again.enabledRules()).toHaveLength(1);
  });

  it("toggles and removes", () => {
    const { rules } = book();
    const saved = rules.save({ when: { on: "fs:change" }, actions: [{ kind: "notify", template: "hi" }] });
    if (typeof saved === "string") throw new Error(saved);
    expect(rules.setEnabled(saved.id, false)).toBe(true);
    expect(rules.enabledRules()).toHaveLength(0);
    expect(rules.remove(saved.id)).toBe(true);
    expect(rules.list()).toEqual([]);
  });

  it("clamps the cooldown to something sane", () => {
    const { rules } = book();
    const wild = rules.save({ when: { on: "fs:change" }, actions: [{ kind: "notify", template: "x" }], cooldownMs: 5 });
    if (typeof wild === "string") throw new Error(wild);
    expect(wild.cooldownMs).toBe(250);
    const slow = rules.save({ when: { on: "fs:change" }, actions: [{ kind: "notify", template: "x" }], cooldownMs: 999_999 });
    if (typeof slow === "string") throw new Error(slow);
    expect(slow.cooldownMs).toBe(60_000);
  });

  it("ignores a corrupt file and keeps working", () => {
    const { rules, fs } = book();
    fs.write(RULES_PATH, "{ nope", { createParents: true });
    rules.load();
    expect(rules.list()).toEqual([]);
  });
});
