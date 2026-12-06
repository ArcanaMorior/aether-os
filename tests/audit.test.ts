import { describe, expect, it } from "vitest";
import { AuditLog, causeLabel } from "../src/kernel/audit";

describe("audit log", () => {
  const log = () => new AuditLog();

  it("records causes newest first", () => {
    const audit = log();
    audit.record({ at: 1, path: "/notes/a.md", kind: "create", bytes: 10, cause: { source: "user" } });
    audit.record({ at: 2, path: "/notes/a.md", kind: "update", bytes: 20, cause: { source: "rule", name: "Oggi" } });
    const recent = audit.recent();
    expect(recent.map((entry) => entry.at)).toEqual([2, 1]);
    expect(recent[0]?.cause).toEqual({ source: "rule", name: "Oggi" });
  });

  it("filters by path and caps the result", () => {
    const audit = log();
    for (let i = 0; i < 10; i += 1) {
      audit.record({ at: i, path: i % 2 === 0 ? "/notes/even.md" : "/notes/odd.md", kind: "update", bytes: 1, cause: { source: "user" } });
    }
    expect(audit.recent(10, "odd")).toHaveLength(5);
    expect(audit.recent(3)).toHaveLength(3);
    expect(audit.forPath("/notes/even.md").every((entry) => entry.path === "/notes/even.md")).toBe(true);
  });

  it("stays bounded", () => {
    const audit = log();
    for (let i = 0; i < 400; i += 1) {
      audit.record({ at: i, path: `/notes/${i}.md`, kind: "update", bytes: 1, cause: { source: "user" } });
    }
    expect(audit.size).toBe(300);
    expect(audit.recent(1)[0]?.path).toBe("/notes/399.md");
  });

  it("labels causes in a way a person can read", () => {
    expect(causeLabel({ source: "user" })).toBe("you");
    expect(causeLabel({ source: "rule", name: "Oggi" })).toBe("rule · Oggi");
    expect(causeLabel({ source: "link" })).toBe("another session");
    expect(causeLabel({ source: "recipe", name: "Triage" })).toBe("recipe · Triage");
    expect(causeLabel({ source: "system", app: "digest" })).toBe("module · digest");
  });
});
