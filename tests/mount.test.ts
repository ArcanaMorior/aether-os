import { describe, expect, it } from "vitest";
import {
  MAX_MOUNT_FILES,
  mountFilePath,
  mountPathFor,
  planSync,
  relativeToMount,
  shouldSkipDirectory,
  shouldSkipFile,
} from "../src/shared/mount";

describe("mount rules", () => {
  it("skips caches, dependency trees and dotfiles", () => {
    for (const name of ["node_modules", "dist", ".git", "target", "__pycache__"]) {
      expect(shouldSkipDirectory(name), name).toBe(true);
    }
    expect(shouldSkipDirectory("src")).toBe(false);

    for (const name of [".env", ".DS_Store", "logo.png", "archive.zip", "id_rsa"]) {
      expect(shouldSkipFile(name), name).toBe(true);
    }
    for (const name of ["README.md", "main.ts", "conf.yml", "data.json"]) {
      expect(shouldSkipFile(name), name).toBe(false);
    }
  });

  it("names the mount from the folder, never colliding", () => {
    expect(mountPathFor("My Notes")).toBe("/mnt/my-notes");
    expect(mountPathFor("  ")).toBe("/mnt/folder");
    expect(mountPathFor("src")).toBe("/mnt/src");
    expect(mountPathFor("src", ["/mnt/src"])).toBe("/mnt/src-2");
    expect(mountPathFor("src", ["/mnt/src", "/mnt/src-2"])).toBe("/mnt/src-3");
    expect(mountPathFor("src", ["/MNT/SRC"])).toBe("/mnt/src-2");
  });

  it("maps disk paths into the mirror and back", () => {
    expect(mountFilePath("/mnt/repo", "src/main.ts")).toBe("/mnt/repo/src/main.ts");
    expect(mountFilePath("/mnt/repo", "./src//main.ts")).toBe("/mnt/repo/src/main.ts");
    expect(mountFilePath("/mnt/repo", "../etc/passwd")).toBe("/mnt/repo/etc/passwd");
    expect(relativeToMount("/mnt/repo", "/mnt/repo/src/a.ts")).toBe("src/a.ts");
    expect(relativeToMount("/mnt/repo", "/mnt/repo")).toBeNull();
    expect(relativeToMount("/mnt/repo", "/mnt/repository/a.ts")).toBeNull();
  });

  it("plans writes and removals from the disk snapshot", () => {
    const mirror = new Map<string, string>([
      ["/mnt/r/keep.md", "same"],
      ["/mnt/r/old.md", "gone on disk"],
      ["/mnt/r/edit.md", "before"],
    ]);
    const plan = planSync("/mnt/r", mirror, [
      { path: "keep.md", text: "same" },
      { path: "edit.md", text: "after" },
      { path: "new.md", text: "fresh" },
    ]);

    expect(plan.unchanged).toBe(1);
    expect(plan.write.map((entry) => entry.path).sort()).toEqual(["edit.md", "new.md"]);
    expect(plan.remove).toEqual(["/mnt/r/old.md"]);
  });

  it("reports an emptied folder as a full removal", () => {
    const mirror = new Map<string, string>([["/mnt/r/a.md", "x"]]);
    const plan = planSync("/mnt/r", mirror, []);
    expect(plan.write).toEqual([]);
    expect(plan.remove).toEqual(["/mnt/r/a.md"]);
    expect(MAX_MOUNT_FILES).toBe(400);
  });
});
