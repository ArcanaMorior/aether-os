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
