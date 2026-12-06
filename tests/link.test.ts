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

describe("linked sessions — conflicts", () => {
  it("merges two simultaneous edits to different parts of one file", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Shared.md", "# Shared\n\nline two\n\nline three");
    await settle();

    // Both sides edit in the same tick, before either message is delivered.
    a.fs.write("/notes/Shared.md", "# Shared\n\nline two edited in A\n\nline three");
    b.fs.write("/notes/Shared.md", "# Shared\n\nline two\n\nline three edited in B");

    await settle(120);

    const fromA = a.fs.read("/notes/Shared.md");
    const fromB = b.fs.read("/notes/Shared.md");
    expect(fromA).toBe(fromB);
    expect(fromA).toContain("edited in A");
    expect(fromA).toContain("edited in B");
    expect(fromA).not.toContain("<<<<<<<");
  });

  it("converges on identical conflict markers when the same line changed twice", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Conflict.md", "alpha\nbeta\ngamma");
    await settle();

    a.fs.write("/notes/Conflict.md", "alpha\nA wrote this\ngamma");
    b.fs.write("/notes/Conflict.md", "alpha\nB wrote this\ngamma");

    await settle(120);

    const fromA = a.fs.read("/notes/Conflict.md");
    const fromB = b.fs.read("/notes/Conflict.md");
    expect(fromA).toBe(fromB);
    expect(fromA).toContain("<<<<<<<");
    expect(fromA).toContain("=======");
    expect(fromA).toContain(">>>>>>>");
    expect(fromA).toContain("A wrote this");
    expect(fromA).toContain("B wrote this");
    expect(fromA).toContain("beta"); // the ancestor survives in the base section
  });

  it("does not invent a conflict for a sequential edit", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Seq.md", "one\ntwo");
    await settle();

    a.fs.write("/notes/Seq.md", "one\ntwo\nthree");
    await settle();
    expect(b.fs.read("/notes/Seq.md")).toBe("one\ntwo\nthree");

    b.fs.write("/notes/Seq.md", "one\ntwo\nthree\nfour");
    await settle();
    expect(a.fs.read("/notes/Seq.md")).toBe("one\ntwo\nthree\nfour");
    expect(a.fs.read("/notes/Seq.md")).not.toContain("<<<<<<<");
    expect(b.fs.read("/notes/Seq.md")).not.toContain("<<<<<<<");
  });

  it("keeps both appended lines instead of calling it a conflict", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Append.md", "head");
    await settle();
    a.fs.write("/notes/Append.md", "head\nfrom A");
    b.fs.write("/notes/Append.md", "head\nfrom B");
    await settle(120);
    const text = a.fs.read("/notes/Append.md");
    expect(text).toBe(b.fs.read("/notes/Append.md"));
    expect(text).toContain("from A");
    expect(text).toContain("from B");
    expect(a.link.mergedConflicts + b.link.mergedConflicts).toBe(0);
  });

  it("counts a merge that really conflicted", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Counted.md", "x\noriginal line\ny");
    await settle();
    a.fs.write("/notes/Counted.md", "x\nA rewrote this\ny");
    b.fs.write("/notes/Counted.md", "x\nB rewrote this\ny");
    await settle(120);
    expect(a.link.mergedConflicts + b.link.mergedConflicts).toBeGreaterThan(0);
    expect(a.fs.read("/notes/Counted.md")).toBe(b.fs.read("/notes/Counted.md"));
  });
});

describe("linked sessions — convergence after a crossing write", () => {
  it("republishes a merge so a peer that fast-forwarded agrees", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Cross.md", "one\ntwo\nthree");
    await settle();

    // A writes, B writes, and B's message reaches A first: A fast-forwards to
    // B's text, then the merge B computes has to reach A, or the two differ.
    a.fs.write("/notes/Cross.md", "one\nA edit\nthree");
    await settle(20);
    b.fs.write("/notes/Cross.md", "one\nB edit\nthree");
    await settle(200);

    expect(a.fs.read("/notes/Cross.md")).toBe(b.fs.read("/notes/Cross.md"));
  });

  it("does not loop: a republished merge settles", async () => {
    const { a, b } = pair();
    a.fs.write("/notes/Settle.md", "alpha\nbeta");
    await settle();
    a.fs.write("/notes/Settle.md", "alpha\nA line");
    b.fs.write("/notes/Settle.md", "alpha\nB line");
    await settle(150);
    const first = a.fs.read("/notes/Settle.md");
    await settle(400);
    expect(a.fs.read("/notes/Settle.md")).toBe(first);
    expect(b.fs.read("/notes/Settle.md")).toBe(first);
  });
});
