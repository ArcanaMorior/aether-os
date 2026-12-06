import { describe, expect, it, vi } from "vitest";
import { IntentRegistry } from "../src/kernel/intents";

function registry(): IntentRegistry {
  const intents = new IntentRegistry();
  intents.register({
    id: "new-note",
    title: "New note",
    group: "Workspace",
    prefix: "new note",
    prefixAliases: ["nuova nota"],
    run: () => undefined,
  });
  intents.register({
    id: "open-files",
    title: "Open Files",
    group: "Modules",
    titleAliases: ["Apri Files"],
    keywords: ["file", "cartella"],
    run: () => undefined,
  });
  return intents;
}

describe("IntentRegistry localisation", () => {
  it("matches a localised prefix and keeps the argument", () => {
    const results = registry().search("nuova nota Field log");
    expect(results[0]?.command.id).toBe("new-note");
    expect(results[0]?.arg).toBe("Field log");
  });

  it("still matches the canonical prefix", () => {
    const results = registry().search("new note Field log");
    expect(results[0]?.command.id).toBe("new-note");
    expect(results[0]?.arg).toBe("Field log");
  });

  it("accepts a prefix with no argument", () => {
    const results = registry().search("nuova nota");
    expect(results[0]?.command.id).toBe("new-note");
    expect(results[0]?.arg).toBe("");
  });

  it("matches localised titles and keywords", () => {
    const byTitle = registry().search("apri files");
    expect(byTitle[0]?.command.id).toBe("open-files");
    const byKeyword = registry().search("cartella");
    expect(byKeyword[0]?.command.id).toBe("open-files");
  });
});

describe("IntentRegistry registration", () => {
  it("warns instead of silently losing a command registered twice", () => {
    const intents = new IntentRegistry();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    intents.register({ id: "dup", title: "First", group: "System", run: () => undefined });
    intents.register({ id: "dup", title: "Second", group: "System", run: () => undefined });

    expect(intents.get("dup")?.title).toBe("Second");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('"dup"');
    warn.mockRestore();
  });

  it("disposing the winner removes the command, disposing the loser does not", () => {
    const intents = new IntentRegistry();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const offFirst = intents.register({ id: "x", title: "First", group: "System", run: () => undefined });
    const offSecond = intents.register({ id: "x", title: "Second", group: "System", run: () => undefined });

    offFirst();
    expect(intents.get("x")?.title).toBe("Second");
    offSecond();
    expect(intents.get("x")).toBeUndefined();
  });
});
