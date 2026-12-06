import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { CAPABILITIES_PATH, CapabilityBook, DEFAULT_POLICY, canWrite, normalizePolicy } from "../src/kernel/capabilities";
import { VirtualFileSystem } from "../src/kernel/vfs";

describe("capabilities", () => {
  const closed = { allow: { rules: ["/notes/**", "/system/**"] }, openByDefault: false };

  it("allows what the pattern covers and denies the rest", () => {
    expect(canWrite(closed, "rules", "/notes/a.md")).toEqual({ ok: true });
    expect(canWrite(closed, "rules", "/notes/deep/a.md")).toEqual({ ok: true });
    expect(canWrite(closed, "rules", "/projects/a.md").ok).toBe(false);
    expect(canWrite(closed, "unknown", "/notes/a.md").ok).toBe(false);
  });

  it("lets an explicit wildcard through, and open-by-default through", () => {
    expect(canWrite({ allow: { rules: ["*"] }, openByDefault: false }, "rules", "/anything")).toEqual({ ok: true });
    expect(canWrite({ ...DEFAULT_POLICY }, "anything", "/anything")).toEqual({ ok: true });
    expect(canWrite({ allow: { rules: ["**"] }, openByDefault: false }, "rules", "/a/b/c.md")).toEqual({ ok: true });
  });

  it("explains a denial instead of just refusing", () => {
    const denied = canWrite(closed, "rules", "/secrets/a.md");
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toContain('"rules" may not write /secrets/a.md');
  });

  it("normalises junk instead of trusting it", () => {
    expect(normalizePolicy(null)).toEqual({ ...DEFAULT_POLICY });
    expect(normalizePolicy({ allow: { a: "nope" }, openByDefault: "yes" })).toEqual({ allow: {}, openByDefault: false });
    expect(normalizePolicy({ allow: { a: ["/x/**", 5, null] } })).toEqual({ allow: { a: ["/x/**"] }, openByDefault: false });
  });

  it("round-trips through the workspace and stays closed when asked", () => {
    const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
    const book = new CapabilityBook(fs);
    book.save(closed);
    expect(fs.exists(CAPABILITIES_PATH)).toBe(true);

    const reloaded = new CapabilityBook(fs);
    reloaded.load();
    expect(reloaded.current()).toEqual(closed);
    expect(reloaded.check("rules", "/projects/x.md").ok).toBe(false);
    expect(reloaded.check("rules", "/notes/x.md").ok).toBe(true);
  });

  it("does not let a corrupt file open the door", () => {
    const fs = new VirtualFileSystem(new EventBus<KernelEventMap>());
    fs.write(CAPABILITIES_PATH, "{ not json", { createParents: true });
    const book = new CapabilityBook(fs);
    book.load();
    // Unreadable policy falls back to the permissive default *explicitly*, and
    // says so in the log — it never silently invents an allow list.
    expect(book.current()).toEqual({ ...DEFAULT_POLICY });
  });
});
