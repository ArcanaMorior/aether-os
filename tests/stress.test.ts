import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { History } from "../src/kernel/history";
import { Kernel } from "../src/kernel/kernel";
import { VirtualFileSystem } from "../src/kernel/vfs";
import { DEFAULT_SETTINGS, type Settings } from "../src/shared/types";

function booted(): Kernel {
  const kernel = new Kernel({});
  kernel.boot();
  return kernel;
}

describe("stress: large workspaces", () => {
  it("stores and round-trips a 1 MB note", () => {
    const kernel = booted();
    const body = `# Big\n\n${"0123456789abcdef".repeat(65_536)}`; // ~1 MiB
    expect(new TextEncoder().encode(body).length).toBeGreaterThan(1_000_000);

    kernel.fs.write("/notes/big.md", body);
    expect(kernel.fs.read("/notes/big.md")).toHaveLength(body.length);
    expect(kernel.fs.byteSize).toBeGreaterThan(1_000_000);

    const snapshot = kernel.fs.serialize();
    const probe = new VirtualFileSystem(new EventBus<KernelEventMap>());
    probe.hydrate(snapshot);
    expect(probe.read("/notes/big.md")).toBe(body);
    expect(probe.nodeCount).toBe(kernel.fs.nodeCount);
  });

  it("handles 1,000 files without losing a node", () => {
    const kernel = booted();
    kernel.fs.mkdir("/bulk");
    for (let index = 0; index < 1_000; index += 1) {
      kernel.fs.write(`/bulk/file-${String(index).padStart(4, "0")}.md`, `# ${index}`);
    }

    expect(kernel.fs.list("/bulk")).toHaveLength(1_000);
    expect(kernel.fs.exists("/bulk/file-0999.md")).toBe(true);
    expect(kernel.fs.read("/bulk/file-0500.md")).toBe("# 500");

    const found = kernel.fs.search("file-0500", 5);
    expect(found[0]?.path).toBe("/bulk/file-0500.md");

    const probe = new VirtualFileSystem(new EventBus<KernelEventMap>());
    probe.hydrate(kernel.fs.serialize());
    expect(probe.list("/bulk")).toHaveLength(1_000);
  });

  it("keeps 50 history states under a long editing session", () => {
    const bus = new EventBus<KernelEventMap>();
    const fs = new VirtualFileSystem(bus, { now: () => 1 });
    const state = { settings: { ...DEFAULT_SETTINGS } as Settings };
    const history = new History({
      fs,
      bus,
      now: () => 1,
      getSettings: () => state.settings,
      applySettings: (next) => {
        state.settings = next;
      },
      limit: 50,
    });
    fs.mkdir("/notes");
    fs.write("/notes/log.md", "0");
    history.reset("Start");

    for (let index = 1; index <= 120; index += 1) {
      fs.write("/notes/log.md", `line ${index}`);
      history.record(`Edit ${index}`);
    }

    const { entries } = history.timeline();
    expect(entries).toHaveLength(50);
    expect(entries.at(-1)?.label).toBe("Edit 120");
    expect(entries.some((entry) => entry.label === "Start")).toBe(false);

    // The oldest surviving state still restores a coherent filesystem.
    expect(history.restore(0)).toBe(true);
    expect(fs.read("/notes/log.md")).toBe("line 71");
    expect(history.restore(49)).toBe(true);
    expect(fs.read("/notes/log.md")).toBe("line 120");
  });
});
