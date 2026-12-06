import { describe, expect, it } from "vitest";
import { MAX_DISK_BYTES, diskImportName, isTextName, uniqueName } from "../src/shared/disk";

describe("disk import rules", () => {
  it("accepts text and source files, rejects binaries", () => {
    for (const name of ["notes.md", "log.txt", "data.JSON", "script.ts", "conf.yml", "noext"]) {
      if (name === "noext") {
        expect(isTextName(name)).toBe(false);
      } else {
        expect(isTextName(name), name).toBe(true);
      }
    }
    for (const name of ["shot.png", "song.mp3", "archive.zip", "a.env.example", "x.md.exe"]) {
      expect(isTextName(name), name).toBe(false);
    }
  });

  it("keeps only the base name and drops control characters", () => {
    expect(diskImportName("/home/user/notes.md")).toBe("notes.md");
    expect(diskImportName("C:\\Users\\me\\brief.txt")).toBe("brief.txt");
    expect(diskImportName("we\u0000ird\nname.md")).toBe("weirdname.md");
    expect(diskImportName("...hidden.md")).toBe("hidden.md");
    expect(diskImportName("   ")).toBe("imported.txt");
    expect(diskImportName("/")).toBe("imported.txt");
  });

  it("caps absurd names instead of letting the VFS refuse them", () => {
    const long = `${"a".repeat(400)}.md`;
    expect(diskImportName(long).length).toBeLessThanOrEqual(96);
  });

  it("never overwrites: collisions get a counter, case-insensitively", () => {
    expect(uniqueName("notes.md", [])).toBe("notes.md");
    expect(uniqueName("notes.md", ["notes.md"])).toBe("notes 2.md");
    expect(uniqueName("notes.md", ["notes.md", "notes 2.md"])).toBe("notes 3.md");
    expect(uniqueName("Notes.md", ["notes.md"])).toBe("Notes 2.md");
    expect(uniqueName("README", ["readme"])).toBe("README 2");
    expect(uniqueName(".gitignore", [".gitignore"])).toBe(".gitignore 2");
  });

  it("guards at 1 MB per file", () => {
    expect(MAX_DISK_BYTES).toBe(1_000_000);
  });
});
