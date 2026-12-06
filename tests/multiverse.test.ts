import { describe, expect, it } from "vitest";
import { Kernel } from "../src/kernel/kernel";
import { adoptFromBranch, compareBranches, diffSnapshots, snapshotFiles } from "../src/kernel/multiverse";

/**
 * Two timelines, compared. The invariant that matters: adopting writes only what
 * you asked for, never deletes, and leaves the other branch untouched.
 */
function seeded(): { kernel: Kernel; branchId: string } {
  const kernel = new Kernel({ link: false });
  kernel.boot();
  kernel.fs.write("/notes/A.md", "alpha\n", { createParents: true });
  kernel.history.flush();

  // A fork with different content, then the main branch keeps going.
  kernel.history.fork("esperimento");
  const branchId = kernel.history.branchesSummary().find((branch) => branch.active)?.id ?? "";
  kernel.fs.write("/notes/A.md", "alpha modificato\n");
  kernel.fs.write("/notes/B.md", "beta\n", { createParents: true });
  kernel.history.flush();

  const main = kernel.history.branchesSummary().find((branch) => !branch.active);
  if (main) kernel.history.switchBranch(main.id);
  kernel.fs.write("/notes/C.md", "gamma\n", { createParents: true });
  kernel.history.flush();
  return { kernel, branchId };
}

describe("diffing two snapshots", () => {
  it("tells added, removed and changed apart", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    const before = kernel.fs.serialize();
    kernel.fs.write("/notes/X.md", "x", { createParents: true });
    kernel.fs.write("/notes/Welcome.md", "rewritten");
    const after = kernel.fs.serialize();

    expect([...snapshotFiles(before).keys()].length).toBeGreaterThan(0);

    // Statuses are read from the *source*: "added" means the source has it and
    // the target does not.
    const fromAfter = diffSnapshots(after, before);
    expect(fromAfter.find((entry) => entry.path === "/notes/X.md")?.status).toBe("added");
    expect(fromAfter.find((entry) => entry.path === "/notes/Welcome.md")?.status).toBe("changed");

    const fromBefore = diffSnapshots(before, after);
    expect(fromBefore.find((entry) => entry.path === "/notes/X.md")?.status).toBe("removed");
  });
});

describe("comparing branches", () => {
  it("measures what the other branch has that this one does not", () => {
    const { kernel, branchId } = seeded();
    const comparison = compareBranches(kernel, branchId);
    expect(comparison).not.toBeNull();
    if (!comparison) return;
    expect(comparison.source.name).toBe("esperimento");
    const paths = comparison.entries.map((entry) => entry.path);
    expect(paths).toContain("/notes/B.md"); // only in the branch
    expect(paths).toContain("/notes/C.md"); // only in main → "removed" here
    expect(comparison.added).toBeGreaterThanOrEqual(1);
    expect(comparison.changed).toBeGreaterThanOrEqual(1);
  });

  it("returns null for an unknown branch", () => {
    const kernel = new Kernel({ link: false });
    kernel.boot();
    expect(compareBranches(kernel, "nope")).toBeNull();
  });
});

describe("adopting from a branch", () => {
  it("writes only the requested paths, into the active branch", () => {
    const { kernel, branchId } = seeded();
    const before = kernel.fs.read("/notes/A.md");
    const result = adoptFromBranch(kernel, branchId, ["/notes/B.md"]);
    expect(result.ok).toBe(true);
    expect(result.written).toBe(1);
    expect(kernel.fs.read("/notes/B.md")).toBe("beta\n");
    // Untouched: not adopted, and the other branch is not modified by reading it.
    expect(kernel.fs.read("/notes/A.md")).toBe(before);
    expect(kernel.fs.exists("/notes/C.md")).toBe(true);
  });

  it("adopting a changed file brings its content over", () => {
    const { kernel, branchId } = seeded();
    const result = adoptFromBranch(kernel, branchId, ["/notes/A.md"]);
    expect(result.written).toBe(1);
    expect(kernel.fs.read("/notes/A.md")).toBe("alpha modificato\n");
  });

  it("skips paths the source does not have instead of deleting them", () => {
    const { kernel, branchId } = seeded();
    const result = adoptFromBranch(kernel, branchId, ["/notes/DoesNotExist.md", "/notes/C.md"]);
    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(2);
    expect(kernel.fs.exists("/notes/C.md")).toBe(true);
  });

  it("attributes the adopted writes in the audit", () => {
    const { kernel, branchId } = seeded();
    adoptFromBranch(kernel, branchId, ["/notes/B.md"]);
    const entry = kernel.audit.recent(10).find((item) => item.path === "/notes/B.md");
    expect(entry?.cause.source).toBe("system");
    expect(entry?.cause.app).toBe("multiverse");
  });
});
