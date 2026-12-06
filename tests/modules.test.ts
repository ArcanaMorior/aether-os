import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { MODULE_REGISTRY, ModuleRegistry, modulePath, parseModule } from "../src/kernel/modules";
import { checkRead, checkWrite, describeCapabilities } from "../src/kernel/module-caps";
import { VirtualFileSystem } from "../src/kernel/vfs";

const SOURCE = `/* aether-module: {"id":"kanban","name":"Kanban","tagline":"Board over notes","capabilities":{"fsRead":["/notes/**"],"fsWrite":["/notes/**"],"pipes":true}} */
export default { mount(ctx) { return () => undefined; } };
`;

function fs(): VirtualFileSystem {
  return new VirtualFileSystem(new EventBus<KernelEventMap>());
}

describe("module manifests", () => {
  it("reads the manifest out of the header and keeps the body", () => {
    const parsed = parseModule(SOURCE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.manifest.id).toBe("kanban");
    expect(parsed.manifest.capabilities?.fsRead).toEqual(["/notes/**"]);
    expect(parsed.manifest.capabilities?.pipes).toBe(true);
    expect(parsed.source).toContain("export default");
    expect(parsed.source).not.toContain("aether-module");
  });

  it("refuses a file without a header, a bad id or missing name", () => {
    expect(parseModule("export default {}").ok).toBe(false);
    expect(parseModule('/* aether-module: {"name":"X"} */').ok).toBe(false);
    expect(parseModule('/* aether-module: {"id":"Bad Id","name":"X"} */').ok).toBe(false);
    expect(parseModule('/* aether-module: {"id":"ok"} */').ok).toBe(false);
  });

  it("summarises the grant in words a person reads before installing", () => {
    const manifest = { id: "k", name: "K", capabilities: { fsRead: ["/notes/**"], pipes: true } };
    expect(describeCapabilities(manifest.capabilities)).toEqual([
      "read /notes/**",
      "write: nothing",
      "pipes",
    ]);
  });
});

describe("capability checks", () => {
  const manifest = { id: "k", name: "K", capabilities: { fsRead: ["/notes/**"], fsWrite: ["/notes/**"] } };

  it("allows the granted paths and refuses the rest", () => {
    expect(checkRead(manifest, "/notes/a.md").ok).toBe(true);
    expect(checkRead(manifest, "/secrets/a.md").ok).toBe(false);
    expect(checkWrite(manifest, "/notes/a.md").ok).toBe(true);
    expect(checkWrite(manifest, "/etc/passwd").ok).toBe(false);
    expect(checkRead(manifest, "/etc/passwd").reason).toContain("may not read /etc/passwd");
  });

  it("treats an empty grant as no access at all", () => {
    expect(checkRead({ id: "x", name: "X" }, "/notes/a.md").ok).toBe(false);
    expect(checkWrite({ id: "x", name: "X" }, "/notes/a.md").ok).toBe(false);
  });
});

describe("module registry", () => {
  it("installs, persists and reloads", () => {
    const vfs = fs();
    const registry = new ModuleRegistry(vfs);
    const parsed = parseModule(SOURCE);
    if (!parsed.ok) throw new Error(parsed.error);
    registry.install(parsed.manifest, SOURCE);

    expect(vfs.exists(modulePath("kanban"))).toBe(true);
    expect(vfs.exists(MODULE_REGISTRY)).toBe(true);

    const reloaded = new ModuleRegistry(vfs);
    reloaded.load();
    expect(reloaded.list().map((module) => module.manifest.id)).toEqual(["kanban"]);
    expect(reloaded.get("kanban")?.enabled).toBe(true);
  });

  it("disables and removes, and remembers the state", () => {
    const vfs = fs();
    const registry = new ModuleRegistry(vfs);
    const parsed = parseModule(SOURCE);
    if (!parsed.ok) throw new Error(parsed.error);
    registry.install(parsed.manifest, SOURCE);

    expect(registry.setEnabled("kanban", false)).toBe(true);
    const again = new ModuleRegistry(vfs);
    again.load();
    expect(again.get("kanban")?.enabled).toBe(false);

    expect(again.remove("kanban")).toBe(true);
    expect(vfs.exists(modulePath("kanban"))).toBe(false);
  });

  it("ignores a broken module file instead of failing the boot", () => {
    const vfs = fs();
    vfs.write(modulePath("broken"), "export default {}", { createParents: true });
    const registry = new ModuleRegistry(vfs);
    registry.load();
    expect(registry.list()).toEqual([]);
  });
});
