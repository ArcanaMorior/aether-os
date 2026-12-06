import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { History } from "../src/kernel/history";
import { VirtualFileSystem } from "../src/kernel/vfs";
import { DEFAULT_SETTINGS, type Settings } from "../src/shared/types";

interface Harness {
  bus: EventBus<KernelEventMap>;
  fs: VirtualFileSystem;
  history: History;
  state: { settings: Settings };
}

function harness(): Harness {
  const bus = new EventBus<KernelEventMap>();
  const fs = new VirtualFileSystem(bus, { now: () => 1 });
  const state = { settings: { ...DEFAULT_SETTINGS } };
  const history = new History({
    fs,
    bus,
    now: () => 1,
    getSettings: () => state.settings,
    applySettings: (next) => {
      state.settings = next;
    },
  });
  fs.mkdir("/notes");
  history.reset("Start");
  return { bus, fs, history, state };
}

describe("History", () => {
  it("records filesystem changes and restores either direction", () => {
    const { fs, history } = harness();
    fs.write("/notes/a.md", "alpha");
    history.record("Added a");
    fs.write("/notes/b.md", "beta");
    history.record("Added b");
    fs.write("/notes/a.md", "alpha v2");
    history.record("Edited a");

    expect(history.timeline().entries).toHaveLength(4);
    expect(history.cursorIndex).toBe(3);

    expect(history.restore(1)).toBe(true);
    expect(fs.exists("/notes/b.md")).toBe(false);
    expect(fs.read("/notes/a.md")).toBe("alpha");
    expect(history.cursorIndex).toBe(1);
    expect(history.canRedo).toBe(true);

    expect(history.restore(3)).toBe(true);
    expect(fs.read("/notes/a.md")).toBe("alpha v2");
    expect(fs.read("/notes/b.md")).toBe("beta");
  });

  it("truncates the redo branch after a new edit", () => {
    const { fs, history } = harness();
    fs.write("/notes/a.md", "one");
    history.record("one");
    fs.write("/notes/a.md", "two");
    history.record("two");
    history.restore(1);

    fs.write("/notes/c.md", "branch");
    history.record("branch");
    const { entries, cursor } = history.timeline();
    expect(entries.map((entry) => entry.label)).toEqual(["Start", "one", "branch"]);
    expect(cursor).toBe(2);
    expect(history.canRedo).toBe(false);
  });

  it("captures appearance changes in the same timeline", () => {
    const h = harness();
    h.state.settings = { ...h.state.settings, theme: "light" };
    h.history.record("Theme light", "settings");
    expect(h.history.timeline().entries).toHaveLength(2);
    expect(h.history.restore(0)).toBe(true);
    expect(h.state.settings.theme).toBe(DEFAULT_SETTINGS.theme);
  });

  it("coalesces pending edits and ignores no-ops", () => {
    const { fs, history } = harness();
    fs.write("/notes/a.md", "x");
    history.schedule("Edit a");
    history.flush();
    history.record("No change");
    expect(history.timeline().entries).toHaveLength(2);
  });

  it("keeps the timeline bounded while preserving reachable state", () => {
    const { fs, history } = harness();
    for (let i = 0; i < 60; i += 1) {
      fs.write("/notes/log.md", String(i));
      history.record(`Edit ${i}`);
    }
    const { entries, cursor } = history.timeline();
    expect(entries.length).toBeLessThanOrEqual(50);
    expect(cursor).toBe(entries.length - 1);
    expect(history.restore(0)).toBe(true);
    expect(fs.exists("/notes/log.md")).toBe(true);
  });
});
