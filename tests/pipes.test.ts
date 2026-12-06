import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { PipeHub } from "../src/kernel/pipes";

function makeHub(): { bus: EventBus<KernelEventMap>; hub: PipeHub } {
  const bus = new EventBus<KernelEventMap>();
  return { bus, hub: new PipeHub(bus) };
}

describe("PipeHub", () => {
  it("routes values synchronously between modules", () => {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "notes", name: "Notes" }, {
      id: "content",
      name: "Content",
      kind: "text",
    });
    const received: string[] = [];
    hub.declareInput({ id: "terminal", name: "Terminal" }, {
      id: "command",
      name: "Command",
      kind: "text",
    }, (envelope) => received.push(String(envelope.value)));

    const link = hub.connect("notes::out::content", "terminal::in::command");
    expect(typeof link).not.toBe("string");
    publish("ls");
    publish("pwd");
    expect(received).toEqual(["ls", "pwd"]);
    expect(hub.getState().links[0]?.lastPreview).toBe("pwd");
  });

  it("replays the latest value when a link is created", () => {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "monitor", name: "Monitor" }, {
      id: "frame",
      name: "Frame",
      kind: "json",
    });
    const received: unknown[] = [];
    hub.declareInput({ id: "panel", name: "Panel" }, {
      id: "data",
      name: "Data",
      kind: "json",
    }, (envelope) => received.push(envelope.value));

    publish({ fps: 60 });
    hub.connect("monitor::out::frame", "panel::in::data");
    expect(received).toEqual([{ fps: 60 }]);
  });

  it("refuses kind mismatches and self-links", () => {
    const { hub } = makeHub();
    hub.declareOutput({ id: "a", name: "A" }, { id: "n", name: "Number", kind: "number" });
    hub.declareInput({ id: "b", name: "B" }, { id: "p", name: "Path", kind: "path" }, () => undefined);
    hub.declareInput({ id: "a", name: "A" }, { id: "self", name: "Self", kind: "number" }, () => undefined);

    expect(hub.connect("a::out::n", "b::in::p")).toMatch(/Kind mismatch/);
    expect(hub.connect("a::out::n", "a::in::self")).toMatch(/different modules/);
  });

  it("prunes links when an input or a module goes away", () => {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "a", name: "A" }, { id: "n", name: "Number", kind: "number" });
    const offInput = hub.declareInput({ id: "b", name: "B" }, { id: "n", name: "Number", kind: "number" }, () => undefined);
    hub.connect("a::out::n", "b::in::n");
    expect(hub.getState().links).toHaveLength(1);

    offInput();
    expect(hub.getState().links).toHaveLength(0);

    hub.declareInput({ id: "b", name: "B" }, { id: "n", name: "Number", kind: "number" }, () => undefined);
    hub.connect("a::out::n", "b::in::n");
    hub.removeApp("a");
    expect(hub.getState().links).toHaveLength(0);
    expect(hub.getState().outputs).toHaveLength(0);
    publish(1);
  });

  it("isolates handler failures and reports them", () => {
    const { hub, bus } = makeHub();
    const errors: string[] = [];
    bus.on("toast", ({ message }) => errors.push(message));
    const publish = hub.declareOutput({ id: "a", name: "A" }, { id: "n", name: "Number", kind: "number" });
    hub.declareInput({ id: "b", name: "B" }, { id: "n", name: "Number", kind: "number" }, () => {
      throw new Error("bad target");
    });
    bus.on("toast", () => undefined);
    hub.connect("a::out::n", "b::in::n");
    expect(() => publish(5)).not.toThrow();
    expect(errors[0]).toMatch(/bad target/);
  });

  it("stops runaway cascades instead of freezing the event loop", () => {
    const { hub, bus } = makeHub();
    const warnings: string[] = [];
    bus.on("toast", ({ message, tone }) => {
      if (tone === "warn") warnings.push(message);
    });
    const publishA = hub.declareOutput({ id: "a", name: "A" }, { id: "n", name: "Number", kind: "number" });
    hub.declareInput({ id: "b", name: "B" }, { id: "n", name: "Number", kind: "number" }, () => publishA(2));
    hub.declareOutput({ id: "b", name: "B" }, { id: "n", name: "Number", kind: "number" });
    hub.connect("a::out::n", "b::in::n");
    expect(() => publishA(1)).not.toThrow();
    expect(warnings[0]).toMatch(/cascade/i);
  });

  it("keeps previews bounded and single-line", () => {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "a", name: "A" }, { id: "t", name: "Text", kind: "text" });
    publish(`${"x".repeat(400)}\nnext line`);
    const preview = hub.latestValue("a::out::t")?.preview ?? "";
    expect(preview.length).toBeLessThanOrEqual(180);
    expect(preview.includes("\n")).toBe(false);
  });
});

describe("PipeHub operators", () => {
  function wiring(): { hub: PipeHub; publish: (value: unknown) => void; received: string[]; linkId: () => string } {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "notes", name: "Notes" }, {
      id: "content",
      name: "Content",
      kind: "text",
    });
    const received: string[] = [];
    hub.declareInput({ id: "terminal", name: "Terminal" }, {
      id: "command",
      name: "Command",
      kind: "text",
    }, (envelope) => received.push(String(envelope.value)));
    const link = hub.connect("notes::out::content", "terminal::in::command");
    if (typeof link === "string") throw new Error(link);
    return { hub, publish, received, linkId: () => link.id };
  }

  it("applies the chain on every delivery", () => {
    const { hub, publish, received, linkId } = wiring();
    expect(hub.setTransform(linkId(), "first:1 | upper")).toBeNull();
    publish("ship it\nlater");
    expect(received).toEqual(["SHIP IT"]);
    expect(hub.getState().links[0]?.transform).toBe("first:1 | upper");
  });

  it("replays the cached value through a new chain", () => {
    const { hub, publish, received, linkId } = wiring();
    publish("keep\nthis\nout");
    expect(received).toEqual(["keep\nthis\nout"]);
    expect(hub.setTransform(linkId(), "last:1")).toBeNull();
    expect(received.at(-1)).toBe("out");
  });

  it("drops the envelope and says so instead of delivering an empty string", () => {
    const { hub, publish, received, linkId } = wiring();
    expect(hub.setTransform(linkId(), "grep:todo")).toBeNull();
    publish("nothing relevant");
    expect(received).toEqual([]);
    const link = hub.getState().links[0];
    expect(link?.filtered).toBe(true);
    expect(link?.lastPreview).toBe("— filtered —");

    publish("TODO: real");
    expect(received).toEqual(["TODO: real"]);
    expect(hub.getState().links[0]?.filtered).toBe(false);
  });

  it("refuses an invalid chain and keeps the previous one", () => {
    const { hub, publish, received, linkId } = wiring();
    expect(hub.setTransform(linkId(), "first:2")).toBeNull();
    const error = hub.setTransform(linkId(), "first:0 | nope");
    expect(error).toContain("first needs a positive line count");
    expect(error).toContain('unknown operator "nope"');
    expect(hub.getState().links[0]?.transform).toBe("first:2");
    publish("a\nb\nc");
    expect(received).toEqual(["a\nb"]);
  });

  it("clears back to passthrough", () => {
    const { hub, publish, received, linkId } = wiring();
    expect(hub.setTransform(linkId(), "upper")).toBeNull();
    publish("quiet");
    expect(received).toEqual(["QUIET"]);
    expect(hub.setTransform(linkId(), "")).toBeNull();
    publish("quiet again");
    expect(received.at(-1)).toBe("quiet again");
  });

  it("converts the payload to text and normalises the preview", () => {
    const { hub } = makeHub();
    const publish = hub.declareOutput({ id: "lab", name: "Lab" }, {
      id: "frame",
      name: "Frame",
      kind: "json",
    });
    let kind = "";
    let value: unknown = null;
    hub.declareInput({ id: "terminal", name: "Terminal" }, {
      id: "stream",
      name: "Stream",
      kind: "json",
    }, (envelope) => {
      kind = envelope.kind;
      value = envelope.value;
    });
    const link = hub.connect("lab::out::frame", "terminal::in::stream");
    if (typeof link === "string") throw new Error(link);
    hub.setTransform(link.id, "head:20");
    publish({ frame: 12 });
    expect(kind).toBe("text");
    expect(value).toBe('{"frame":12}'.slice(0, 20));
  });
});
