import { describe, expect, it } from "vitest";
import { ChannelTally } from "../src/apps/monitor/counters";

describe("channel tally", () => {
  it("counts per channel and ranks by volume", () => {
    const tally = new ChannelTally();
    tally.record("fs:change");
    tally.record("fs:change");
    tally.record("toast");
    tally.record("pipe:data");
    tally.record("pipe:data");
    tally.record("pipe:data");

    expect(tally.total).toBe(6);
    const top = tally.top(2);
    expect(top.map((row) => row.name)).toEqual(["pipe:data", "fs:change"]);
    expect(top[0]?.count).toBe(3);
    expect(top[0]?.share).toBeCloseTo(0.5);
  });

  it("breaks ties by name so the list does not jump around", () => {
    const tally = new ChannelTally();
    tally.record("z:one");
    tally.record("a:two");
    expect(tally.top().map((row) => row.name)).toEqual(["a:two", "z:one"]);
  });

  it("stays bounded and keeps the total honest past the cap", () => {
    const tally = new ChannelTally();
    for (let i = 0; i < 80; i += 1) tally.record(`channel:${i}`);
    expect(tally.size).toBe(64);
    expect(tally.total).toBe(80);
    expect(tally.hidden).toBe(16);
    expect(tally.top(80)).toHaveLength(64);
  });

  it("resets everything at once", () => {
    const tally = new ChannelTally();
    tally.record("fs:change");
    tally.reset();
    expect(tally.total).toBe(0);
    expect(tally.size).toBe(0);
    expect(tally.top()).toEqual([]);
  });

  it("snapshots in a stable order for the report", () => {
    const tally = new ChannelTally();
    tally.record("b");
    tally.record("a");
    tally.record("a");
    expect(tally.snapshot()).toEqual({ a: 2, b: 1 });
  });
})
