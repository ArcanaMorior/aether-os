import { describe, expect, it } from "vitest";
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
