import { describe, expect, it } from "vitest";
import {
  parsePersisted,
  serializePersisted,
  STATE_SCHEMA,
  STATE_VERSION,
} from "../src/kernel/persistence";
import type { VfsSnapshot } from "../src/kernel/vfs";
import { DEFAULT_SETTINGS } from "../src/shared/types";

const settings = { ...DEFAULT_SETTINGS };
const vfs: VfsSnapshot = { version: 1, rootId: "root", nodes: [] };

function envelope(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: STATE_VERSION, settings, vfs, ...extra });
}

describe("persistence schema", () => {
  it("reads the current schema without migrating", () => {
    const result = parsePersisted(envelope({ schema: STATE_SCHEMA }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBeNull();
    expect(result.state.schema).toBe(STATE_SCHEMA);
  });

  it("migrates a legacy payload with no schema tag", () => {
    const result = parsePersisted(envelope());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBe(0);
    expect(result.state.schema).toBe(STATE_SCHEMA);
  });

  it("refuses a payload from a newer schema instead of guessing", () => {
    const result = parsePersisted(envelope({ schema: STATE_SCHEMA + 1 }));
    expect(result).toEqual({ ok: false, reason: "future" });
  });

  it("rejects bad JSON, envelopes and schema values", () => {
    expect(parsePersisted(null)).toEqual({ ok: false, reason: "json" });
    expect(parsePersisted("{")).toEqual({ ok: false, reason: "json" });
    expect(parsePersisted(JSON.stringify({ version: 2, settings, vfs }))).toEqual({
      ok: false,
      reason: "version",
    });
    expect(parsePersisted(JSON.stringify({ version: 1, settings: {} }))).toEqual({
      ok: false,
      reason: "shape",
    });
    for (const schema of ["1", -1, 1.5, null]) {
      expect(parsePersisted(envelope({ schema }))).toEqual({ ok: false, reason: "shape" });
    }
  });

  it("stamps the current version and schema when serializing", () => {
    const state = serializePersisted({ settings, vfs, session: { openApps: [], activeApp: null } });
    expect(state.version).toBe(STATE_VERSION);
    expect(state.schema).toBe(STATE_SCHEMA);
  });
});
