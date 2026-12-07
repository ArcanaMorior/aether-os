import { describe, expect, it } from "vitest";
import { Kernel, STATE_KEY, STATE_SCHEMA } from "../src/kernel/kernel";
import { MemoryStore } from "../src/shared/storage";
import { APP_DEFINITIONS } from "../src/apps/registry";

function booted(store?: MemoryStore): Kernel {
  const kernel = new Kernel(store ? { storage: store } : {});
  kernel.boot();
  return kernel;
}

describe("Kernel", () => {
  it("seeds a usable workspace on first boot", () => {
    const kernel = booted();
    expect(kernel.fs.exists("/notes/Welcome.md")).toBe(true);
    expect(kernel.fs.exists("/system/manifest.md")).toBe(true);
    expect(kernel.listApps()).toHaveLength(0);
    expect(kernel.history.timeline().entries).toHaveLength(1);
  });

  it("registers apps, opens them and keeps one active", () => {
    const kernel = booted();
    const load = async () => ({ mount: () => () => undefined });
    kernel.registerApp({ id: "a", name: "A", tagline: "", glyph: "notes", load });
    kernel.registerApp({ id: "b", name: "B", tagline: "", glyph: "files", load });

    expect(kernel.launch("a")).not.toBeNull();
    expect(kernel.launch("b")).not.toBeNull();
    expect(kernel.activeAppId).toBe("b");
    expect(kernel.processes.get("a")?.state).toBe("background");
    expect(kernel.closeApp("b")).toBe(true);
    expect(kernel.activeAppId).toBe("a");
  });

  it("persists the filesystem, settings and session across boots", () => {
    const store = new MemoryStore();
    const first = booted(store);
    first.fs.write("/notes/Persisted.md", "# Saved");
    first.setSettings({ accent: "amber", mode: "deep" });
    first.registerApp({
      id: "notes",
      name: "Notes",
      tagline: "",
      glyph: "notes",
      load: async () => ({ mount: () => () => undefined }),
    });
    first.launch("notes");
    first.persistNow();

    const second = booted(store);
    second.registerApp({
      id: "notes",
      name: "Notes",
      tagline: "",
      glyph: "notes",
      load: async () => ({ mount: () => () => undefined }),
    });
    expect(second.settings.accent).toBe("amber");
    expect(second.settings.mode).toBe("deep");
    expect(second.fs.read("/notes/Persisted.md")).toBe("# Saved");
    expect(second.restoreSession()).toBe(1);
    expect(second.activeAppId).toBe("notes");
  });

  it("finds files and commands through intents", () => {
    const kernel = booted();
    const results = kernel.intents.search("find welcome", 5);
    expect(results.some((result) => result.command.id === "workspace:find")).toBe(true);
    expect(kernel.intents.search("theme light").some((result) => result.command.id === "appearance:theme" && result.arg === "light")).toBe(true);
    expect(kernel.intents.search("new note Field log", 5).some((result) => result.arg)).toBe(true);
  });

  it("resets the workspace and clears history", () => {
    const kernel = booted();
    kernel.fs.write("/notes/temp.md", "x");
    kernel.history.record("Temp");
    kernel.resetWorkspace();
    expect(kernel.fs.exists("/notes/Welcome.md")).toBe(true);
    expect(kernel.fs.exists("/notes/temp.md")).toBe(false);
    expect(kernel.pipes.getState().links).toHaveLength(0);
    expect(kernel.history.timeline().entries).toHaveLength(1);
  });

  it("exports and imports a workspace without reseeding", () => {
    const source = booted();
    source.fs.write("/notes/Imported.md", "# From export");
    source.fs.mkdir("/projects/archive", { recursive: true });
    source.setSettings({ accent: "moss", mode: "canvas", density: "compact" });
    const json = source.exportWorkspace();

    const target = booted();
    target.fs.write("/notes/Should disappear.md", "# old");
    const result = target.importWorkspace(json);

    expect(result.ok).toBe(true);
    expect(target.fs.read("/notes/Imported.md")).toBe("# From export");
    expect(target.fs.exists("/notes/Should disappear.md")).toBe(false);
    expect(target.fs.exists("/projects/archive")).toBe(true);
    expect(target.settings.accent).toBe("moss");
    expect(target.settings.mode).toBe("canvas");
    expect(target.settings.density).toBe("compact");
    expect(target.history.timeline().entries).toHaveLength(1);
  });

  it("rejects malformed imports without touching the current workspace", () => {
    const kernel = booted();
    kernel.fs.write("/notes/keep.md", "keep me");
    const before = kernel.exportWorkspace();

    for (const bad of ["{", '{"version":2}', '{"version":1,"settings":{},"vfs":{}}']) {
      const result = kernel.importWorkspace(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.length).toBeGreaterThan(4);
      expect(kernel.fs.read("/notes/keep.md")).toBe("keep me");
    }

    expect(JSON.parse(kernel.exportWorkspace()).vfs.nodes.length).toBe(
      JSON.parse(before).vfs.nodes.length,
    );
  });

  it("rejects an import that breaks the filesystem tree", () => {
    const kernel = booted();
    const payload = JSON.parse(kernel.exportWorkspace());
    payload.vfs.nodes = payload.vfs.nodes.filter(
      (node: { id: string }) => node.id !== "root",
    );
    const result = kernel.importWorkspace(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    expect(kernel.fs.exists("/notes/Welcome.md")).toBe(true);
  });

  it("migrates a legacy state without a schema tag", () => {
    const store = new MemoryStore();
    const source = booted();
    const legacy = JSON.parse(source.exportWorkspace());
    delete legacy.schema;
    store.write(STATE_KEY, JSON.stringify(legacy));

    const kernel = booted(store);
    expect(kernel.fs.exists("/notes/Welcome.md")).toBe(true);
    kernel.persistNow();
    expect(JSON.parse(store.read(STATE_KEY) ?? "{}").schema).toBe(STATE_SCHEMA);
  });

  it("never overwrites state written by a newer schema", () => {
    const store = new MemoryStore();
    const source = booted();
    const future = JSON.parse(source.exportWorkspace());
    future.schema = STATE_SCHEMA + 1;
    store.write(STATE_KEY, JSON.stringify(future));
    const original = store.read(STATE_KEY);

    const kernel = new Kernel({ storage: store });
    kernel.boot();
    const errors: string[] = [];
    kernel.bus.on("persistence:error", (payload) => errors.push(payload.reason));

    expect(kernel.fs.exists("/notes/Welcome.md")).toBe(true);
    kernel.persistNow();
    expect(store.read(STATE_KEY)).toBe(original);
    expect(errors).toContain("schema");
  });

  it("refuses an import from a newer schema", () => {
    const kernel = booted();
    const payload = JSON.parse(kernel.exportWorkspace());
    payload.schema = STATE_SCHEMA + 1;
    const result = kernel.importWorkspace(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(10);
  });

  it("reports a full store once and keeps running", () => {
    class FullStore extends MemoryStore {
      fail = true;
      override write(key: string, value: string): void {
        if (this.fail) throw new DOMException("full", "QuotaExceededError");
        super.write(key, value);
      }
    }
    const store = new FullStore();
    const kernel = booted(store);
    const errors: string[] = [];
    const toasts: string[] = [];
    kernel.bus.on("persistence:error", (payload) => errors.push(payload.reason));
    kernel.bus.on("toast", (payload) => toasts.push(payload.message));

    kernel.fs.write("/notes/full.md", "x".repeat(32));
    kernel.persistNow();
    kernel.persistNow();

    expect(errors).toEqual(["quota", "quota"]);
    expect(toasts.filter((message) => message.includes("Storage is full"))).toHaveLength(1);

    store.fail = false;
    kernel.persistNow();
    expect(JSON.parse(store.read(STATE_KEY) ?? "{}").version).toBe(1);
  });
  it("the seeded notes name as many modules as the rail has", () => {
    // These are files the product writes to explain itself, so a stale count is
    // a lie in the first screen a new user reads. Adding a module must not be
    // able to outrun them.
    const kernel = booted();
    const count = APP_DEFINITIONS.length;
    expect(kernel.fs.read("/system/keymap.md")).toContain(`Alt + 1…${count}`);
    expect(kernel.fs.read("/notes/Welcome.md")).toContain(`Alt + 1…${count}`);
  });
});

