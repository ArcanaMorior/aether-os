import { describe, expect, it } from "vitest";
import { deltaCapabilities, parseCatalog, planUpdates } from "../src/kernel/catalog";
import type { InstalledModule } from "../src/kernel/modules";

const installed = (id: string, version: string, capabilities = { fsRead: ["/notes/**"] }): InstalledModule => ({
  manifest: { id, name: id, version, capabilities },
  enabled: true,
  path: `/system/modules/${id}.js`,
  bytes: 10,
  installedAt: 0,
});

const CATALOG = JSON.stringify({
  name: "Officina",
  modules: [
    { id: "kanban", name: "Kanban", url: "https://example.com/kanban.js", version: "1.2.0", capabilities: { fsRead: ["/notes/**"], fsWrite: ["/notes/**"] } },
    { id: "kanban", name: "Broken", url: 42 },
    { id: "other", name: "Other", url: "https://example.com/other.js", version: "0.1.0" },
  ],
});

describe("catalogs", () => {
  it("parses entries and drops the unusable ones", () => {
    const parsed = parseCatalog(CATALOG);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.catalog.name).toBe("Officina");
    expect(parsed.catalog.modules.map((module) => module.id)).toEqual(["kanban", "other"]);
  });

  it("refuses a catalog that is not JSON, or has no modules", () => {
    expect(parseCatalog("{").ok).toBe(false);
    expect(parseCatalog("{}")).toEqual({ ok: false, error: "The catalog needs a `modules` array." });
    expect(parseCatalog('{"modules":[]}').ok).toBe(false);
  });

  it("computes what a grant gains and loses", () => {
    const delta = deltaCapabilities({ fsRead: ["/notes/**"] }, { fsRead: ["/notes/**"], fsWrite: ["/notes/**"], pipes: true });
    expect(delta.added.sort()).toEqual(["pipes", "write /notes/**"]);
    expect(delta.removed).toEqual([]);
    expect(deltaCapabilities({ fsRead: ["/notes/**"] }, { fsRead: ["/notes/**"] })).toEqual({ added: [], removed: [] });
  });

  it("offers only what is newer, with its capability delta", () => {
    const parsed = parseCatalog(CATALOG);
    if (!parsed.ok) throw new Error(parsed.error);
    const updates = planUpdates(parsed.catalog, [installed("kanban", "1.0.0")]);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.from).toBe("1.0.0");
    expect(updates[0]?.to).toBe("1.2.0");
    // The update quietly asks for write access: that is what the delta is for.
    expect(updates[0]?.delta.added).toEqual(["write /notes/**"]);
  });

  it("offers nothing when the version is the same or the module is unknown", () => {
    const parsed = parseCatalog(CATALOG);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(planUpdates(parsed.catalog, [installed("kanban", "1.2.0")])).toEqual([]);
    expect(planUpdates(parsed.catalog, [])).toEqual([]);
  });
});
