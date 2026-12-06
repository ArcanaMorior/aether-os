import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";

/**
 * The query engine as the shell sees it: an index that follows the workspace,
 * and an intent provider that answers `tag:` and `state:` without the fuzzy
 * file search getting in the way.
 */
describe("workspace queries in the kernel", () => {
  it("indexes the seeded workspace at boot", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(kernel.index.stats().documents).toBeGreaterThan(0);
  });

  it("answers a tag query from the intent bar", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Oggi.md", "# Oggi\n\n- [ ] tetto #oggi\n", { createParents: true });
    kernel.index.rebuild();

    const results = kernel.intents.search("tag:oggi", 8);
    const paths = results.map((result) => result.command.title);
    expect(paths).toContain("/notes/Oggi.md");
    expect(results[0]?.command.id).toMatch(/^query:/);
  });

  it("keeps the fuzzy provider for plain words", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/Tetto.md", "# Tetto\n", { createParents: true });
    kernel.index.rebuild();
    const results = kernel.intents.search("tetto", 8);
    expect(results.every((result) => !result.command.id.startsWith("query:"))).toBe(true);
  });

  it("filters open tasks only", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.fs.write("/notes/A.md", "- [ ] aperto #x\n", { createParents: true });
    kernel.fs.write("/notes/B.md", "- [x] chiuso #x\n", { createParents: true });
    kernel.index.rebuild();
    const open = kernel.index.search("tag:x state:open").map((hit) => hit.path);
    expect(open).toEqual(["/notes/A.md"]);
    const done = kernel.index.search("tag:x state:done").map((hit) => hit.path);
    expect(done).toEqual(["/notes/B.md"]);
  });

  it("follows an edit after the debounce", async () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    kernel.index.rebuild();
    kernel.fs.write("/notes/Later.md", "- [ ] nuovo #dopo\n", { createParents: true });
    expect(kernel.index.search("tag:dopo")).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(kernel.index.search("tag:dopo").map((hit) => hit.path)).toEqual(["/notes/Later.md"]);
  });
});
