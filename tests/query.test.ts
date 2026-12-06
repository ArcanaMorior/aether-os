import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { WorkspaceIndex, indexDoc, parseQuery, scoreDoc } from "../src/kernel/query";
import { VirtualFileSystem } from "../src/kernel/vfs";

const NOW = Date.UTC(2026, 5, 1);

function workspace(): VirtualFileSystem {
  const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
  fs.write("/notes/oggi.md", "# Oggi\n\n- [ ] sistemare il tetto #oggi\n- [x] pagare #casa\n", { createParents: true });
  fs.write("/notes/vecchio.md", "# Vecchio\n\n- [x] fatto #casa\n", { createParents: true });
  fs.write("/projects/plan.md", "# Piano\n\nvedi [oggi](../notes/oggi.md) #lavoro\n", { createParents: true });
  return fs;
}

describe("query parsing", () => {
  it("reads fields, quoted values and free words", () => {
    const query = parseQuery('tag:#oggi state:open "due parole" tetto');
    expect(query.terms).toEqual([
      { field: "tag", value: "#oggi" },
      { field: "state", value: "open" },
    ]);
    expect(query.free).toEqual(["due parole", "tetto"]);
  });

  it("treats an unknown field as free text, never as an error", () => {
    const query = parseQuery("colore:blu tetto");
    expect(query.terms).toEqual([]);
    expect(query.free).toEqual(["colore:blu", "tetto"]);
  });

  it("ignores a field with no value", () => {
    expect(parseQuery("tag:").free).toEqual(["tag:"]);
  });
});

describe("indexing a document", () => {
  it("extracts tags, tasks and links once", () => {
    const doc = indexDoc("/notes/a.md", "# A\n- [ ] uno #Alfa\n- [x] due #beta\n[link](x.md)", NOW);
    expect(doc.tags.sort()).toEqual(["alfa", "beta"]);
    expect(doc.openTasks).toBe(1);
    expect(doc.doneTasks).toBe(1);
    expect(doc.links).toBe(1);
    expect(doc.name).toBe("a.md");
  });
});

describe("scoring", () => {
  const query = (source: string) => parseQuery(source);
  const doc = (path: string, text: string): ReturnType<typeof indexDoc> => indexDoc(path, text, NOW - 3_600_000);

  it("requires every term to match", () => {
    const target = doc("/notes/a.md", "- [ ] cosa #oggi");
    expect(scoreDoc(target, query("tag:oggi"), NOW)).not.toBeNull();
    expect(scoreDoc(target, query("tag:oggi state:done"), NOW)).toBeNull();
    expect(scoreDoc(target, query("tag:altro"), NOW)).toBeNull();
  });

  it("understands state, since and has", () => {
    const open = doc("/notes/open.md", "- [ ] uno");
    expect(scoreDoc(open, query("state:open"), NOW)).not.toBeNull();
    expect(scoreDoc(open, query("state:done"), NOW)).toBeNull();
    expect(scoreDoc(open, query("has:task"), NOW)).not.toBeNull();
    expect(scoreDoc(open, query("has:link"), NOW)).toBeNull();

    const fresh = doc("/notes/fresh.md", "x");
    fresh.mtime = NOW - 60_000; // one minute old
    expect(scoreDoc(fresh, query("since:7d"), NOW)).not.toBeNull();
    expect(scoreDoc(fresh, query("since:1h"), NOW)).not.toBeNull();
    expect(scoreDoc(fresh, query("since:10s"), NOW)).toBeNull();
  });

  it("prefers a name hit to a body hit", () => {
    const byName = doc("/notes/tetto.md", "niente");
    const byBody = doc("/notes/altro.md", "il tetto");
    const name = scoreDoc(byName, query("tetto"), NOW)?.score ?? 0;
    const body = scoreDoc(byBody, query("tetto"), NOW)?.score ?? 0;
    expect(name).toBeGreaterThan(body);
  });
});

describe("workspace index", () => {
  it("answers a query across files", () => {
    const index = new WorkspaceIndex(workspace(), () => NOW);
    index.rebuild();
    expect(index.stats().documents).toBe(3);
    const hits = index.search("tag:casa");
    expect(hits.map((hit) => hit.path).sort()).toEqual(["/notes/oggi.md", "/notes/vecchio.md"]);
    expect(hits[0]?.snippet.length).toBeGreaterThan(0);
  });

  it("re-indexes one file on touch and forgets deletions", () => {
    const fs = workspace();
    const index = new WorkspaceIndex(fs, () => NOW);
    index.rebuild();
    expect(index.search("tag:nuovo")).toEqual([]);

    fs.write("/notes/oggi.md", "# Oggi\n\n- [ ] nuovo #nuovo\n- [x] casa #casa\n");
    index.touch("/notes/oggi.md");
    expect(index.search("tag:nuovo").map((hit) => hit.path)).toEqual(["/notes/oggi.md"]);

    // A file that no longer exists is dropped from the index on touch.
    fs.remove("/notes/vecchio.md");
    index.touch("/notes/vecchio.md");
    expect(index.search("tag:casa").map((hit) => hit.path)).toEqual(["/notes/oggi.md"]);
  });

  it("builds in slices without blocking, and reports its state", async () => {
    const index = new WorkspaceIndex(workspace(), () => NOW);
    index.schedule();
    expect(index.stats().pending).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(index.stats().pending).toBe(0);
    expect(index.stats().builtAt).not.toBeNull();
    expect(index.search("tag:lavoro").map((hit) => hit.path)).toEqual(["/projects/plan.md"]);
  });

  it("returns nothing for an empty query", () => {
    const index = new WorkspaceIndex(workspace(), () => NOW);
    index.rebuild();
    expect(index.search("   ")).toEqual([]);
  });
});

describe("ranking", () => {
  const now = Date.UTC(2026, 5, 1);
  const doc = (path: string, text: string, ageHours = 1, openTasks = 0) => {
    const indexed = indexDoc(path, text, now - ageHours * 3_600_000);
    indexed.openTasks = openTasks;
    return indexed;
  };
  const score = (d: ReturnType<typeof doc>, q: string): number => scoreDoc(d, parseQuery(q), now)?.score ?? -1;

  it("prefers a name hit over a body hit", () => {
    expect(score(doc("/notes/tetto.md", "niente"), "tetto")).toBeGreaterThan(
      score(doc("/notes/altro.md", "il tetto"), "tetto"),
    );
  });

  it("prefers a prefix hit in the name", () => {
    expect(score(doc("/notes/tetto.md", ""), "tetto")).toBeGreaterThan(
      score(doc("/notes/il-tetto.md", ""), "tetto"),
    );
  });

  it("prefers a fresh file over an old one", () => {
    expect(score(doc("/notes/a.md", "tetto", 1), "tetto")).toBeGreaterThan(
      score(doc("/notes/b.md", "tetto", 24 * 20), "tetto"),
    );
  });

  it("counts repeats, up to a point", () => {
    const many = score(doc("/notes/a.md", "tetto tetto tetto tetto tetto"), "tetto");
    const one = score(doc("/notes/a.md", "tetto"), "tetto");
    expect(many).toBeGreaterThan(one);
    // Eight repetitions must not outrank a name hit.
    expect(score(doc("/notes/tetto.md", "tetto ".repeat(20)), "tetto")).toBeGreaterThan(many);
  });

  it("prefers a shallow path and a file with work left", () => {
    // Same name, different depth: the shallower one wins.
    expect(score(doc("/x.md", "body"), "x")).toBeGreaterThan(score(doc("/deep/deeper/x.md", "body"), "x"));
    expect(score(doc("/a.md", "x", 1, 3), "x")).toBeGreaterThan(score(doc("/a.md", "x", 1, 0), "x"));
  });

  it("orders results by score", () => {
    const index = new WorkspaceIndex(workspace(), () => now);
    index.rebuild();
    const hits = index.search("casa");
    const scores = hits.map((hit) => hit.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});
