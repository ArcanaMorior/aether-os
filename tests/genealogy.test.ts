import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { attachRules } from "../src/kernel/rule-runner";

/**
 * The genealogy: a write caused by a rule points at the change that fired it, and
 * the chain can be walked back. This is what turns `why` from a line into a story.
 */
describe("causal chains", () => {
  it("links a rule's write to the change that triggered it", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    const detach = attachRules(kernel);

    kernel.rules.save({
      name: "Collect",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#oggi" },
      actions: [{ kind: "append", path: "/notes/Inbox.md", template: "- {text}" }],
    });

    kernel.fs.write("/notes/Tetto.md", "- [ ] tetto #oggi\n", { createParents: true });

    const inbox = kernel.audit.recent(20).find((entry) => entry.path === "/notes/Inbox.md");
    expect(inbox).toBeDefined();
    expect(inbox?.cause.source).toBe("rule");
    expect(typeof inbox?.cause.parentId).toBe("number");

    // The parent is the write that fired the rule, and it is the user's.
    const ancestors = kernel.audit.ancestors(inbox?.id ?? 0);
    expect(ancestors).toHaveLength(1);
    expect(ancestors[0]?.path).toBe("/notes/Tetto.md");
    expect(ancestors[0]?.cause.source).toBe("user");
    detach();
  });

  it("keeps the chain honest: no parent when nothing preceded it", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Plain.md", "no rule here\n", { createParents: true });
    const entry = kernel.audit.recent(5).find((item) => item.path === "/notes/Plain.md");
    expect(entry?.cause.parentId).toBeUndefined();
    expect(kernel.audit.ancestors(entry?.id ?? 0)).toEqual([]);
  });

  it("walks several levels back without looping", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    const detach = attachRules(kernel);
    // Two rules chained: the second is triggered by the first one's write.
    kernel.rules.save({
      name: "First",
      when: { on: "fs:change", change: "update", path: "/notes/**", contains: "#catena" },
      actions: [{ kind: "append", path: "/notes/Middle.md", template: "middle #catena" }],
    });
    kernel.rules.save({
      name: "Second",
      when: { on: "fs:change", change: "update", path: "/notes/Middle.md", contains: "#catena" },
      actions: [{ kind: "append", path: "/notes/End.md", template: "end\n" }],
    });

    kernel.fs.write("/notes/Start.md", "inizio #catena\n", { createParents: true });
    const end = kernel.audit.recent(30).find((entry) => entry.path === "/notes/End.md");
    expect(end).toBeDefined();
    const chain = kernel.audit.ancestors(end?.id ?? 0);
    expect(chain.map((entry) => entry.path)).toEqual(["/notes/Middle.md", "/notes/Start.md"]);
    expect(chain.map((entry) => entry.cause.source)).toEqual(["rule", "user"]);
    detach();
  });

  it("a chain of rules stops at the chain limit, and the walk stays bounded", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    const detach = attachRules(kernel);
    for (let i = 0; i < 6; i += 1) {
      kernel.rules.save({
        name: `R${i}`,
        when: { on: "fs:change", change: "update", path: `/notes/step${i}.md` },
        actions: [{ kind: "append", path: `/notes/step${i + 1}.md`, template: `step ${i + 1}\n` }],
      });
    }
    kernel.fs.write("/notes/step0.md", "go\n", { createParents: true });

    // The first hops happen: a rule may trigger another rule.
    expect(kernel.fs.exists("/notes/step1.md")).toBe(true);
    // The chain limit (3) stops it before it becomes a machine eating itself.
    expect(kernel.fs.exists("/notes/step5.md")).toBe(false);

    const deepest = kernel.audit.recent(40).find((entry) => entry.path.startsWith("/notes/step"));
    expect(deepest).toBeDefined();
    expect(kernel.audit.ancestors(deepest?.id ?? 0).length).toBeLessThanOrEqual(4);
    detach();
  });
});
