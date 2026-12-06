import { describe, expect, it, vi } from "vitest";
import { EventBus } from "../src/kernel/event-bus";

interface TestMap {
  ping: { value: number };
  pong: { value: number };
}

describe("EventBus", () => {
  it("delivers typed payloads in subscription order", () => {
    const bus = new EventBus<TestMap>();
    const calls: number[] = [];
    bus.on("ping", ({ value }) => calls.push(value));
    bus.on("ping", ({ value }) => calls.push(value * 10));
    bus.emit("ping", { value: 2 });
    expect(calls).toEqual([2, 20]);
    expect(bus.emissions).toBe(1);
  });

  it("unsubscribes cleanly and supports once", () => {
    const bus = new EventBus<TestMap>();
    const listener = vi.fn();
    const off = bus.on("ping", listener);
    bus.emit("ping", { value: 1 });
    off();
    bus.emit("ping", { value: 2 });

    const once = vi.fn();
    bus.once("pong", once);
    bus.emit("pong", { value: 3 });
    bus.emit("pong", { value: 4 });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it("keeps notifying other listeners if one throws", () => {
    const bus = new EventBus<TestMap>();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const healthy = vi.fn();
    bus.on("ping", () => {
      throw new Error("boom");
    });
    bus.on("ping", healthy);
    expect(() => bus.emit("ping", { value: 1 })).not.toThrow();
    expect(healthy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("taps every emission including internal event names", () => {
    const bus = new EventBus<TestMap>();
    const tap = vi.fn();
    const off = bus.tap(tap);
    bus.emit("ping", { value: 1 });
    off();
    bus.emit("ping", { value: 2 });
    expect(tap).toHaveBeenCalledTimes(1);
    expect(tap.mock.calls[0]?.[0]).toMatchObject({ name: "ping", payload: { value: 1 } });
  });
});
