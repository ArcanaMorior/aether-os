import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import {
  applyPreset,
  isPresetId,
  loadAllPresets,
  loadPreset,
  PRESET_IDS,
  presetEntry,
} from "../src/kernel/presets";
import { parseQuery } from "../src/kernel/query";
import { validateRule } from "../src/kernel/rules";
import { DEFAULT_SETTINGS } from "../src/shared/types";

const ids = [...PRESET_IDS];
const FIELDS = ["tag", "path", "state", "since", "text", "has"];

/**
 * A preset is content, not code. These assertions are the contract from
 * `docs/PRESETS.md`: content that ships whole, paths that stay inside the
 * workspace, and rules that are valid before anyone runs them.
 */
describe("preset catalog", () => {
  it("offers four categories with unique ids, in editorial order", () => {
    expect(ids).toEqual(["red-team", "research", "runbook", "teaching"]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(isPresetId("research")).toBe(true);
    expect(isPresetId("Research ")).toBe(false);
    expect(isPresetId("nope")).toBe(false);
  });

  it("loads the whole catalog in catalog order", async () => {
    const all = await loadAllPresets();
    expect(all.map((preset) => preset.id)).toEqual(ids);
  });

  it("unknown ids resolve to null instead of throwing", async () => {
    await expect(loadPreset("nope")).resolves.toBeNull();
    await expect(loadPreset("")).resolves.toBeNull();
    await expect(loadPreset(" research ")).resolves.not.toBeNull();
  });

  it.each(ids)("%s: writes markdown nobody ships empty", async (id) => {
    const preset = await loadPreset(id);
    expect(preset).not.toBeNull();
    if (!preset) return;

    expect(preset.id).toBe(id);
    expect(preset.files.length).toBeGreaterThan(0);
    expect(preset.title.trim().length).toBeGreaterThan(0);
    expect(preset.summary.trim().length).toBeGreaterThan(0);
    expect(preset.firstMove.trim().length).toBeGreaterThan(0);
    expect(presetEntry(preset)).toBe(preset.files[0]?.path);

    for (const file of preset.files) {
      expect(file.path.startsWith("/")).toBe(true);
      expect(file.path.endsWith(".md")).toBe(true);
      expect(file.content.trim().length).toBeGreaterThan(40);
      expect(file.content.startsWith("# ")).toBe(true);
    }

    // Two files claiming one path would make "kept" mean nothing.
    const paths = preset.files.map((file) => file.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each(ids)("%s: leaves the kernel's own books alone", async (id) => {
    const preset = await loadPreset(id);
    if (!preset) return;
    for (const file of preset.files) {
      // /system holds lenses.json, rules.json, recipes.json and manifests.
      expect(file.path.startsWith("/system/")).toBe(false);
      expect(file.path.includes("..")).toBe(false);
    }
  });

  it.each(ids)("%s: every lens is a query the kernel understands", async (id) => {
    const preset = await loadPreset(id);
    if (!preset) return;
    expect(preset.lenses?.length ?? 0).toBeGreaterThan(0);
    for (const lens of preset.lenses ?? []) {
      expect(lens.name.trim().length).toBeGreaterThan(0);
      expect(parseQuery(lens.query).terms.length).toBeGreaterThan(0);
      // An unknown `field:` silently degrades to free text; catch the typo here.
      for (const token of lens.query.split(/\s+/)) {
        const colon = token.indexOf(":");
        if (colon > 0) expect(FIELDS).toContain(token.slice(0, colon));
      }
    }
  });

  it.each(ids)("%s: every rule is valid and only reports", async (id) => {
    const preset = await loadPreset(id);
    if (!preset) return;
    for (const rule of preset.rules ?? []) {
      expect(validateRule(rule)).toBeNull();
      expect(rule.name.trim().length).toBeGreaterThan(0);
      // A preset must never write into the tree it watches: that is a loop.
      const watched = (rule.when.path ?? "").replace(/\*\*$/, "");
      for (const action of rule.actions) {
        if (action.kind === "append" || action.kind === "write") {
          expect(watched.length === 0 || action.path.startsWith(watched)).toBe(false);
        }
      }
    }
  });
});

describe("applying a preset", () => {
  it("writes the files, pins the lenses and adds the rule", async () => {
    const kernel = new Kernel();
    kernel.boot();
    const preset = await loadPreset("red-team");
    if (!preset) throw new Error("red-team preset missing");

    const result = kernel.applyPreset(preset);
    expect(result.created).toEqual(preset.files.map((file) => file.path));
    expect(result.kept).toEqual([]);
    expect(result.lensesAdded).toBe(preset.lenses?.length ?? 0);
    expect(result.rulesAdded).toBe(preset.rules?.length ?? 0);
    expect(kernel.fs.exists("/ops/findings/F-001.md")).toBe(true);
    expect(kernel.lenses.find("Triage")?.query).toBe("tag:finding state:open");
    expect(kernel.rules.list().map((rule) => rule.name)).toContain("Finding opened");
  });

  it("keeps what is already there instead of overwriting it", async () => {
    const kernel = new Kernel();
    kernel.boot();
    kernel.fs.write("/ops/README.md", "# Mine\n\nMy own notes.\n", { createParents: true });
    const preset = await loadPreset("red-team");
    if (!preset) throw new Error("red-team preset missing");

    const result = kernel.applyPreset(preset);
    expect(result.kept).toContain("/ops/README.md");
    expect(result.created).not.toContain("/ops/README.md");
    expect(kernel.fs.read("/ops/README.md")).toContain("My own notes.");
  });

  it("is idempotent: a second run writes nothing", async () => {
    const kernel = new Kernel();
    kernel.boot();
    const preset = await loadPreset("research");
    if (!preset) throw new Error("research preset missing");

    kernel.applyPreset(preset);
    const before = kernel.audit.lastId();
    const second = kernel.applyPreset(preset);
    expect(second.created).toEqual([]);
    expect(second.lensesAdded).toBe(0);
    expect(second.rulesAdded).toBe(0);
    expect(kernel.audit.lastId()).toBe(before);
  });

  it("applies two presets without one eating the other", async () => {
    const kernel = new Kernel();
    kernel.boot();
    const research = await loadPreset("research");
    const teaching = await loadPreset("teaching");
    if (!research || !teaching) throw new Error("presets missing");

    kernel.applyPreset(research);
    kernel.applyPreset(teaching);
    expect(kernel.fs.exists("/research/draft/Chapter 1.md")).toBe(true);
    expect(kernel.fs.exists("/course/syllabus.md")).toBe(true);
    expect(kernel.lenses.list().map((lens) => lens.name)).toEqual([
      "Open questions",
      "Read this month",
      "To grade",
      "Still to hand out",
    ]);
  });

  it("reports a refusal instead of throwing when a book says no", () => {
    const result = applyPreset(
      {
        id: "research",
        title: "T",
        summary: "S",
        firstMove: "F",
        glyph: "notes",
        assumes: [],
        files: [{ path: "/a.md", content: "# a\n" }],
        lenses: [{ name: "L", query: "tag:x" }],
        rules: [
          { name: "R", when: { on: "fs:change" }, actions: [{ kind: "notify", template: "hi" }] },
        ],
      },
      {
        fs: { exists: () => false, write: () => undefined },
        lenses: { find: () => undefined, save: () => "refused" },
        rules: { list: () => [], save: () => "refused" },
      },
    );
    expect(result.created).toEqual(["/a.md"]);
    expect(result.lensesKept).toBe(1);
    expect(result.rulesKept).toBe(1);
  });

  it("does not touch the settings it lands in", async () => {
    const kernel = new Kernel();
    kernel.boot();
    const before = { ...kernel.settings };
    const preset = await loadPreset("runbook");
    if (!preset) throw new Error("runbook preset missing");
    kernel.applyPreset(preset);
    expect(kernel.settings).toEqual(before);
    expect(before).toEqual(DEFAULT_SETTINGS);
  });

  it("is indexed like any other write: a preset lens answers immediately", async () => {
    const kernel = new Kernel();
    kernel.boot();
    const preset = await loadPreset("teaching");
    if (!preset) throw new Error("teaching preset missing");
    kernel.applyPreset(preset);
    const lens = kernel.lenses.find("To grade");
    expect(lens).toBeDefined();
    if (!lens) return;
    expect(kernel.lensResults(lens).length).toBeGreaterThan(0);
  });
});
