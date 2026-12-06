import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { attachRules } from "../src/kernel/rule-runner";

/**
 * The runner against a real kernel, because the interesting part is what it does
 * to the workspace: appending, not looping, and giving up when it should.
 */
function harness() {
  // A controllable clock: cooldowns are part of the contract, and a test that
  // waits for real time is a test that flakes.
  const clock = { now: 1_000_000 };
  const kernel = new Kernel({ link: false, now: () => clock.now });
  kernel.boot();
  const fired: string[] = [];
  const toasts: string[] = [];
  kernel.bus.on("rule:fired", (event) => fired.push(event.name));
  kernel.bus.on("toast", (event) => toasts.push(event.message));
  const detach = attachRules(kernel);
  return { kernel, detach, fired, toasts, clock };
}

describe("rule runner", () => {
  it("appends when a note gains the trigger text", () => {
    const { kernel, detach, fired } = harness();
    kernel.rules.save({
      name: "Oggi",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- {text}" }],
    });

    kernel.fs.write("/notes/Tetto.md", "#oggi: sistemare il tetto");
    expect(kernel.fs.read("/notes/Oggi.md")).toBe("- #oggi: sistemare il tetto\n");
    expect(fired).toEqual(["Oggi"]);

    // A write that does not contain the trigger does nothing.
    kernel.fs.write("/notes/Other.md", "niente da fare");
    expect(kernel.fs.read("/notes/Oggi.md")).toBe("- #oggi: sistemare il tetto\n");
    detach();
  });

  it("never fires on the write it just made", () => {
    const { kernel, detach, fired, clock } = harness();
    // A rule whose action re-triggers its own condition: the classic loop.
    kernel.rules.save({
      name: "Loop",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Oggi.md", template: "- #oggi {text}" }],
      cooldownMs: 250,
    });

    kernel.fs.write("/notes/In.md", "#oggi prima");
    const after = kernel.fs.read("/notes/Oggi.md");
    clock.now += 1_000; // past the cooldown, still the same session
    kernel.fs.write("/notes/In.md", "#oggi seconda");
    // Two user writes, two appends: the rule's own writes are not input.
    expect(kernel.fs.read("/notes/Oggi.md").split("\n").filter(Boolean)).toHaveLength(2);
    expect(after).toContain("prima");
    expect(fired).toHaveLength(2);
    detach();
  });

  it("respects the cooldown", () => {
    const { kernel, detach, fired } = harness();
    kernel.rules.save({
      name: "Slow",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "notify", template: "seen {path}" }],
      cooldownMs: 60_000,
    });
    kernel.fs.write("/notes/a.md", "one");
    kernel.fs.write("/notes/b.md", "two");
    expect(fired).toHaveLength(1);
    detach();
  });

  it("runs a recipe when the rule says so", () => {
    const { kernel, detach } = harness();
    kernel.pipes.declareOutput({ id: "notes", name: "Notes" }, { id: "note", name: "Note content", kind: "text" });
    kernel.pipes.declareInput({ id: "terminal", name: "Terminal" }, { id: "stream", name: "Stream", kind: "text" }, () => undefined);
    kernel.recipes.save({ name: "ToShell", from: "notes::out::note", to: "terminal::in::stream", transform: "upper" });
    kernel.rules.save({
      name: "Route",
      when: { on: "fs:change", path: "/notes/**", contains: "run" },
      actions: [{ kind: "run-recipe", recipe: "ToShell" }],
    });

    kernel.fs.write("/notes/run.md", "run this");
    expect(kernel.pipes.getState().links).toHaveLength(1);
    detach();
  });

  it("says so when a recipe in a rule is missing", () => {
    const { kernel, detach, toasts } = harness();
    kernel.rules.save({
      name: "Broken",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "run-recipe", recipe: "nope" }],
    });
    kernel.fs.write("/notes/x.md", "hello");
    expect(toasts.some((message) => message.includes('recipe "nope" is missing'))).toBe(true);
    detach();
  });

  it("stops listening when detached", () => {
    const { kernel, detach, fired } = harness();
    kernel.rules.save({
      name: "Any",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "notify", template: "x" }],
    });
    detach();
    kernel.fs.write("/notes/late.md", "after detach");
    expect(fired).toEqual([]);
  });
});

describe("rule capabilities", () => {
  it("refuses a write outside the policy, and says why", () => {
    const clock = { now: 2_000_000 };
    const kernel = new Kernel({ link: false, now: () => clock.now });
    kernel.boot();
    const toasts: string[] = [];
    kernel.bus.on("toast", (event) => toasts.push(event.message));
    const detach = attachRules(kernel);

    kernel.capabilities.save({ allow: { "rule:Bounded": ["/notes/**"] }, openByDefault: false });
    kernel.rules.save({
      name: "Bounded",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "append", path: "/secrets/leak.md", template: "{text}" }],
    });

    kernel.fs.write("/notes/in.md", "secret", { createParents: true });
    expect(kernel.fs.exists("/secrets/leak.md")).toBe(false);
    expect(toasts.some((message) => message.includes("blocked"))).toBe(true);

    // The same rule writing inside its surface still works.
    kernel.rules.save({
      name: "Allowed",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "append", path: "/notes/inbox.md", template: "- {text}" }],
    });
    kernel.capabilities.save({ allow: { "rule:Bounded": ["/notes/**"], "rule:Allowed": ["/notes/**"] }, openByDefault: false });
    clock.now += 1_000;
    kernel.fs.write("/notes/again.md", "legit", { createParents: true });
    expect(kernel.fs.read("/notes/inbox.md")).toContain("legit");
    detach();
  });
});
