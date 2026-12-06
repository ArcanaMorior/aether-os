import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The shell stylesheet is a pure import list, and the cascade order is
 * load-bearing: `responsive.css` must stay last, or its media queries lose to
 * the base rules they are meant to override. That invariant used to live in a
 * comment; here it is enforced.
 */

const here = dirname(fileURLToPath(import.meta.url));
const entry = readFileSync(join(here, "..", "src", "shell", "shell.css"), "utf8");

const statements = entry
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.length > 0);

const imports = statements.filter((line) => line.startsWith("@import"));

describe("shell stylesheet structure", () => {
  it("is nothing but an ordered import list", () => {
    expect(imports.length).toBeGreaterThan(0);
    expect(statements.filter((line) => !line.startsWith("@import"))).toEqual([]);
  });

  it("keeps the responsive layer last", () => {
    expect(imports.at(-1)).toBe('@import "./css/responsive.css";');
  });

  it("imports every surface exactly once", () => {
    const paths = imports.map((line) => line.replace(/@import\s+"|";/g, ""));
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("resolves every import to a real file", () => {
    for (const line of imports) {
      const path = line.replace(/@import\s+"\.\/|";/g, "");
      expect(() => readFileSync(join(here, "..", "src", "shell", path)), path).not.toThrow();
    }
  });
});
