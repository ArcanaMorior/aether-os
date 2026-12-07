import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The README links to files in this repository, and nothing checked that they exist.
 * A deleted workflow stayed linked from the Deploy section for a day: the text
 * promised a file that was gone, which is the same class of lie as a stale number.
 *
 * Only relative links are checked — external URLs answer to other people, and the
 * build cannot afford to fetch them.
 */
describe("README links", () => {
  for (const file of ["README.md", "CONTRIBUTING.md", "AGENTS.md", "docs/RELEASING.md"]) {
    it(`${file} only links to files that exist`, () => {
      const text = readFileSync(join(root, file), "utf8");
      const missing: string[] = [];
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1] ?? "";
        if (/^(https?:|mailto:|#)/.test(target)) continue;
        const path = target.split("#")[0] ?? "";
        if (!path) continue;
        const absolute = path.startsWith("/") ? join(root, path) : resolve(join(root, dirname(file)), path);
        if (!existsSync(absolute)) missing.push(target);
      }
      expect(missing, `${file}: links to files that do not exist`).toEqual([]);
    });
  }
});
