import { afterEach, describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";

/**
 * Linked sessions: two kernels, one channel, one workspace.
 *
 * Node ships a real BroadcastChannel, so these tests exercise the same
 * transport the browser uses — no fake bus, no mocked socket.
 */

let channelCounter = 0;
let open: Kernel[] = [];

function pair(): { a: Kernel; b: Kernel; channel: string } {
  channelCounter += 1;
  const channel = `aether-test-${process.pid}-${channelCounter}`;
  const a = new Kernel({ link: { channel, heartbeatMs: 20, peerTtlMs: 200 } });
  const b = new Kernel({ link: { channel, heartbeatMs: 20, peerTtlMs: 200 } });
  a.boot();
  b.boot();
  open.push(a, b);
  return { a, b, channel };
}

/** BroadcastChannel delivery is a macrotask, so give it a beat. */
const settle = (ms = 40): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  for (const kernel of open) kernel.link.stop();
  open = [];
});

describe("linked sessions", () => {
  it("mirrors a file written in one session into the other", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Shared.md", "# Shared from A");

    await settle();

    expect(b.fs.exists("/notes/Shared.md")).toBe(true);
    expect(b.fs.read("/notes/Shared.md")).toBe("# Shared from A");
    expect(b.link.mirroredOps).toBe(1);
  });

  it("mirrors deletes, directories and moves", async () => {
    const { a, b } = pair();
    a.fs.mkdir("/projects/linked", { recursive: true });
    a.fs.write("/projects/linked/brief.md", "brief");
    await settle();
    expect(b.fs.exists("/projects/linked/brief.md")).toBe(true);

    a.fs.move("/projects/linked/brief.md", "/projects/linked/final.md");
    await settle();
    expect(b.fs.exists("/projects/linked/brief.md")).toBe(false);
    expect(b.fs.read("/projects/linked/final.md")).toBe("brief");

    a.fs.remove("/projects/linked", { recursive: true });
    await settle();
    expect(b.fs.exists("/projects/linked")).toBe(false);
  });

  it("mirrors settings without bouncing them back", async () => {
    const { a, b } = pair();
    a.setSettings({ theme: "light", accent: "amber" });

    await settle();

    expect(b.settings.theme).toBe("light");
    expect(b.settings.accent).toBe("amber");
    // The remote apply must not echo: A still shows its own single change.
    expect(a.link.mirroredOps).toBe(0);
  });

  it("counts the peer and forgets it when it leaves", async () => {
    const { a, b } = pair();
    await settle();
    expect(a.link.peers).toBe(1);
    expect(b.link.peers).toBe(1);

    b.link.stop();
    await settle(80);
    expect(a.link.peers).toBe(0);
  });

  it("stays isolated when linking is disabled", async () => {
    const channel = `aether-test-solo-${process.pid}-${channelCounter}`;
    const lonely = new Kernel({ link: false });
    const other = new Kernel({ link: { channel, heartbeatMs: 20 } });
    lonely.boot();
    other.boot();
    open.push(lonely, other);

    expect(lonely.link.available).toBe(false);
    lonely.fs.write("/notes/Isolated.md", "only here");
    await settle();
    expect(other.fs.exists("/notes/Isolated.md")).toBe(false);
  });

  it("keeps separate timelines per session", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Timeline.md", "a");
    await settle();
    // History commits on a debounce; flush both so the assertion is about
    // which session recorded the change, not about timer length.
    b.history.flush();
    a.history.flush();
    const mirrored = b.history.timeline().entries;
    expect(mirrored.length).toBeGreaterThan(1);
    expect(mirrored.at(-1)?.label).toContain("Timeline");
    // Each session keeps its own timeline: the peer can undo the mirror alone.
    expect(a.history.timeline().entries.length).toBe(mirrored.length);
  });
});
