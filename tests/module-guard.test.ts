import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { guardFs, guardedContext } from "../src/shell/module-loader";
import { handleRpc } from "../src/shell/module-worker";
import type { ModuleManifest } from "../src/kernel/modules";

/**
 * The hostile module, at the level where it matters: the guard. The e2e proves
 * the whole path; this proves the boundary refuses precisely.
 */
const bounded: ModuleManifest = {
  id: "bounded",
  name: "Bounded",
  capabilities: { fsRead: ["/notes/**"], fsWrite: ["/notes/**"] },
};

describe("module filesystem guard", () => {
  const kernel = new Kernel({ link: false });
  kernel.boot();
  const guarded = guardFs(kernel.fs, bounded);

  it("allows reads and writes inside the grant", () => {
    guarded.write("/notes/ok.md", "hello", { createParents: true });
    expect(guarded.read("/notes/ok.md")).toBe("hello");
    expect(guarded.exists("/notes/ok.md")).toBe(true);
  });

  it("refuses a read outside the grant, with a reason", () => {
    kernel.fs.write("/secrets/keys.txt", "shh", { createParents: true });
    expect(() => guarded.read("/secrets/keys.txt")).toThrow(/may not|no read capability/);
    expect(guarded.exists("/secrets/keys.txt")).toBe(false);
  });

  it("refuses a write outside the grant and leaves the kernel untouched", () => {
    expect(() => guarded.write("/secrets/x", "pwn", { createParents: true })).toThrow(
      /no write capability/,
    );
    expect(kernel.fs.exists("/secrets/x")).toBe(false);
  });

  it("refuses remove and mkdir outside the grant", () => {
    expect(() => guarded.remove("/secrets/keys.txt")).toThrow(/no write capability/);
    expect(() => guarded.mkdir("/secrets/deeper")).toThrow(/no write capability/);
    expect(kernel.fs.exists("/secrets/keys.txt")).toBe(true);
  });

  it("hands a module a context without pipes when it did not ask for them", () => {
    const base = {
      kernel,
      appId: "bounded",
      // The guard never touches the DOM; a plain object is enough here and
      // keeps this a Node test.
      root: {} as unknown as HTMLElement,
      params: {},
      signal: new AbortController().signal,
      pipes: { output: () => () => undefined, input: () => () => undefined },
      halo: { show: () => undefined, hide: () => undefined },
      commands: { register: () => () => undefined },
      setTitle: () => undefined,
      setWidgets: () => undefined,
      notify: () => undefined,
      onParams: () => () => undefined,
      isActive: () => true,
      onVisibility: () => () => undefined,
    };
    const ctx = guardedContext(base as never, bounded);
    expect(() => ctx.pipes.output({ id: "x", name: "X", kind: "text" })).toThrow(/no pipe capability/);
    expect(() => ctx.commands.register({ id: "c", title: "C", run: () => undefined })).toThrow(
      /no command capability/,
    );
    // The kernel facade keeps the filesystem but not the rest of the machine.
    expect(ctx.kernel.fs).toBeDefined();
    expect((ctx.kernel as { history?: unknown }).history).toBeUndefined();
    expect((ctx.kernel as { audit?: unknown }).audit).toBeUndefined();
  });
});

describe("worker RPC boundary", () => {
  const kernel = new Kernel({ link: false });
  kernel.boot();
  const call = (method: string, args: unknown[], manifest: ModuleManifest = bounded) =>
    handleRpc(kernel.fs, manifest, { method, args }, () => []);

  it("serves reads inside the grant and refuses outside", () => {
    kernel.fs.write("/notes/ok.md", "hello", { createParents: true });
    const inside = call("fs.read", ["/notes/ok.md"]);
    expect(inside).toEqual({ ok: true, value: "hello" });

    const outside = call("fs.read", ["/secrets/keys.txt"]);
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.error).toContain("may not read");
  });

  it("lists a directory it was granted, and only that", () => {
    const listed = call("fs.list", ["/notes"]);
    expect(listed.ok).toBe(true);
    expect(call("fs.list", ["/system"]).ok).toBe(false);
  });

  it("refuses writes outside the grant and leaves the kernel untouched", () => {
    const denied = call("fs.write", ["/secrets/x", "pwn"]);
    expect(denied.ok).toBe(false);
    expect(kernel.fs.exists("/secrets/x")).toBe(false);
    expect(call("fs.write", ["/notes/ok2.md", "fine"]).ok).toBe(true);
    expect(kernel.fs.read("/notes/ok2.md")).toBe("fine");
  });

  it("answers an unknown method with an error, never with access", () => {
    const unknown = call("process.exec", ["rm", "-rf", "/"]);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toContain("Unknown method");
  });

  it("gives a module with no grant nothing at all", () => {
    const blind: ModuleManifest = { id: "blind", name: "Blind" };
    expect(call("fs.read", ["/notes/ok.md"], blind).ok).toBe(false);
    expect(call("fs.list", ["/notes"], blind).ok).toBe(false);
  });
});
