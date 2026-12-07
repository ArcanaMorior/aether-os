import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { impactOf } from "../src/kernel/impact";
import { attachWatches, watchQueries } from "../src/kernel/watch";
import { readCaret, rememberCaret } from "../src/shared/caret";
import { MemoryStore } from "../src/shared/storage";
import { forgetHabits, predictNext, rememberHabit } from "../src/shell/presence/habits";
import { forgetDesktop, restoreDesktop, trackDesktop } from "../src/shell/presence/resume";

/** A kernel with one registered module, so a desktop can point at something. */
function deskKernel(): Kernel {
  const kernel = new Kernel();
  kernel.boot();
  kernel.registerApp({
    id: "notes",
    name: "Notes",
    tagline: "",
    glyph: "notes",
    load: async () => ({ mount: () => () => undefined }),
  });
  return kernel;
}

describe("impact: what depends on a path", () => {
  it("finds inbound links by absolute path, by bare name and by relative path", () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/notes/Target.md", "# Target\n", { createParents: true });
    kernel.fs.write(
      "/notes/A.md",
      "See [t](/notes/Target.md) and nothing else.\n",
      { createParents: true },
    );
    kernel.fs.write("/notes/B.md", "See [t](Target.md).\n", { createParents: true });
    kernel.fs.write("/notes/C.md", "See [t](../notes/Target.md).\n", { createParents: true });
    kernel.fs.write("/notes/D.md", "No links here.\n", { createParents: true });
    kernel.index.rebuild();

    const impact = impactOf("/notes/Target.md", { index: kernel.index });
    expect(impact.inbound.sort()).toEqual(["/notes/A.md", "/notes/B.md", "/notes/C.md"]);
    expect(impact.total).toBe(3);
  });

  it("counts the rules, lenses and recipes that point at it", () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/notes/Target.md", "# Target\n", { createParents: true });
    kernel.index.rebuild();
    kernel.rules.save({
      name: "Watch target",
      when: { on: "fs:change", path: "/notes/**" },
      actions: [{ kind: "append", path: "/notes/Inbox.md", template: "- {path}" }],
    });
    kernel.lenses.save({ name: "Target lens", query: "path:/notes/Target.md" });
    kernel.recipes.save({ name: "Mirror", from: "notes", to: "terminal", transform: "" });

    const impact = impactOf("/notes/Target.md", {
      index: kernel.index,
      rules: kernel.rules,
      lenses: kernel.lenses,
      recipes: kernel.recipes,
    });
    expect(impact.rules).toContain("Watch target");
    expect(impact.lenses).toContain("Target lens");
    expect(impact.total).toBeGreaterThanOrEqual(2);
  });

  it("says nothing about a file nobody points at", () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/notes/Lonely.md", "# Lonely\n", { createParents: true });
    kernel.index.rebuild();
    const impact = impactOf("/notes/Lonely.md", { index: kernel.index });
    expect(impact.total).toBe(0);
  });
});

describe("watch: a line in a note becomes an instrument", () => {
  it("reads directives and ignores fenced code", () => {
    expect(watchQueries("#watch state:open tag:oggi")).toEqual(["state:open tag:oggi"]);
    expect(watchQueries("text\n  #watch path:/notes/**\nmore")).toEqual(["path:/notes/**"]);
    expect(watchQueries("#watch state:open\n#watch state:open")).toEqual(["state:open"]);
    expect(watchQueries("```\n#watch state:open\n```")).toEqual([]);
    expect(watchQueries("#watched something")).toEqual([]);
  });

  it("pins the lens when the line is written and removes it when it goes", () => {
    const kernel = new Kernel();
    kernel.boot();
    const detach = attachWatches(kernel);

    kernel.fs.write("/notes/Desk.md", "# Desk\n\n#watch state:done\n", { createParents: true });
    // The watcher debounces by design; give the timer its window.
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        const lens = kernel.lenses.list().find((item) => item.origin === "watch" && item.query === "state:done");
        expect(lens?.query).toBe("state:done");

        kernel.fs.write("/notes/Desk.md", "# Desk\n\nNo directive any more.\n");
        setTimeout(() => {
          expect(
            kernel.lenses.list().some((item) => item.origin === "watch" && item.query === "state:done"),
          ).toBe(false);
          detach();
          resolve();
        }, 220);
      }, 220);
    });
  });

  it("picks up a directive that was already in the workspace at boot", () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/notes/Old.md", "# Old\n\n#watch tag:oggi\n", { createParents: true });
    const detach = attachWatches(kernel);
    expect(kernel.lenses.list().map((lens) => lens.query)).toContain("tag:oggi");
    detach();
  });

  it("never reads the kernel's own books", () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/system/notes.md", "# watch state:done\n", { createParents: true });
    const detach = attachWatches(kernel);
    expect(kernel.lenses.list().some((lens) => lens.query === "state:done")).toBe(false);
    detach();
  });
});

describe("habits: what this hour usually means", () => {
  const at = (hour: number): number => new Date(2026, 0, 5, hour, 10, 0).getTime();

  it("says nothing after a single occurrence", () => {
    const store = new MemoryStore();
    rememberHabit(store, { id: "a", input: "theme light", title: "Switch theme" }, at(9));
    expect(predictNext(store, at(9))).toBeNull();
  });

  it("predicts what happens at this hour, and stays quiet right after", () => {
    const store = new MemoryStore();
    for (const day of [1, 2, 3]) {
      rememberHabit(store, { id: "a", input: "theme light", title: "Switch theme" }, at(9) + day * 86_400_000);
    }
    const habit = predictNext(store, at(9) + 10 * 86_400_000);
    expect(habit?.id).toBe("a");
    // The same intent, ten minutes after it ran, is not a prediction.
    expect(predictNext(store, at(9) + 3 * 86_400_000)).toBeNull();
  });

  it("prefers this hour over the hour next to it", () => {
    const store = new MemoryStore();
    const day = 86_400_000;
    for (const offset of [day, 2 * day]) {
      rememberHabit(store, { id: "morning", input: "open files", title: "Files" }, at(9) + offset);
      rememberHabit(store, { id: "ten", input: "open notes", title: "Notes" }, at(10) + offset);
    }
    // Two days later, at each hour: the habit that lives *in* that hour wins.
    expect(predictNext(store, at(10) + 3 * day)?.id).toBe("ten");
    expect(predictNext(store, at(9) + 3 * day)?.id).toBe("morning");
  });

  it("ignores a timestamp from the future instead of going quiet forever", () => {
    const store = new MemoryStore();
    const future = at(9) + 86_400_000;
    rememberHabit(store, { id: "a", input: "theme light", title: "Theme" }, future);
    rememberHabit(store, { id: "a", input: "theme light", title: "Theme" }, future);
    expect(predictNext(store, at(9))?.id).toBe("a");
  });

  it("forgets everything on request", () => {
    const store = new MemoryStore();
    rememberHabit(store, { id: "a", input: "x", title: "X" }, at(9));
    forgetHabits(store);
    expect(predictNext(store, at(9))).toBeNull();
  });
});

describe("resume: the desk comes back", () => {
  it("restores the module, its params and its split", () => {
    const kernel = deskKernel();
    const store = new MemoryStore();
    kernel.launch("notes", { path: "/notes/Welcome.md" });
    const detach = trackDesktop(kernel, store);
    kernel.bus.emit("ui:split", { appId: "notes" });
    detach();

    kernel.closeApp();
    expect(kernel.activeAppId).toBeNull();
    const restored = restoreDesktop(kernel, store);
    expect(restored).toBe("notes");
    expect(kernel.activeAppId).toBe("notes");
    expect(kernel.processes.get("notes")?.params.path).toBe("/notes/Welcome.md");
  });

  it("refuses a stale desk instead of pretending", () => {
    const kernel = deskKernel();
    const store = new MemoryStore();
    kernel.launch("notes");
    const detach = trackDesktop(kernel, store);
    detach();
    const raw = JSON.parse(store.read("aether.desktop.v1") ?? "{}");
    store.write(
      "aether.desktop.v1",
      JSON.stringify({ ...raw, at: Date.now() - 40 * 86_400_000 }),
    );
    expect(restoreDesktop(kernel, store)).toBeNull();
    forgetDesktop(store);
    expect(store.read("aether.desktop.v1")).toBeNull();
  });
});

describe("caret: where you were in a file", () => {
  it("remembers an offset per path, newest first and capped", () => {
    const store = new MemoryStore();
    rememberCaret("/notes/A.md", 12, 1, store);
    rememberCaret("/notes/B.md", 3, 2, store);
    rememberCaret("/notes/A.md", 40, 3, store);
    expect(readCaret("/notes/A.md", store)).toBe(40);
    expect(readCaret("/notes/B.md", store)).toBe(3);
    expect(readCaret("/notes/Missing.md", store)).toBeNull();
    for (let i = 0; i < 60; i += 1) rememberCaret(`/notes/F${i}.md`, i, i, store);
    expect(JSON.parse(store.read("aether.caret.v1") ?? "[]")).toHaveLength(40);
  });
});
