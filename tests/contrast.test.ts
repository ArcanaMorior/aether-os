import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/design/contrast";
import { THEME_PACKS } from "../src/design/theme";

type Tokens = Record<string, string>;
type Appearance = "dark" | "light";
const APPEARANCES: Appearance[] = ["dark", "light"];
const ACCENTS = ["signal", "cobalt", "moss", "amber"] as const;

const css = readFileSync(
  fileURLToPath(new URL("../src/design/tokens.css", import.meta.url)),
  "utf8",
);

function parseDeclarations(body: string): Tokens {
  const tokens: Tokens = {};
  for (const match of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[`--${match[1]}`] = (match[2] ?? "").trim();
  }
  return tokens;
}

function blocks(source: string): Array<{ selector: string; tokens: Tokens }> {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: (match[1] ?? "").trim().replace(/\s+/g, " "),
    tokens: parseDeclarations(match[2] ?? ""),
  }));
}

function basePalette(appearance: Appearance): Tokens {
  const selector = appearance === "dark" ? ":root" : '[data-theme="light"]';
  return blocks(css)
    .filter((block) => block.selector === selector)
    .reduce<Tokens>((merged, block) => ({ ...merged, ...block.tokens }), {});
}

function accentPalette(accent: string, appearance: Appearance): Tokens {
  const selector =
    appearance === "dark" ? `[data-accent="${accent}"]` : `[data-theme="light"][data-accent="${accent}"]`;
  return blocks(css)
    .filter((block) => block.selector === selector)
    .reduce<Tokens>((merged, block) => ({ ...merged, ...block.tokens }), {});
}

function palette(packId: string, appearance: Appearance, accent: string): Tokens {
  const pack = THEME_PACKS.find((candidate) => candidate.id === packId) ?? THEME_PACKS[0]!;
  return {
    ...basePalette(appearance),
    ...pack[appearance],
    ...accentPalette(accent, appearance),
  };
}

describe("WCAG contrast across every theme combination", () => {
  for (const pack of THEME_PACKS) {
    for (const appearance of APPEARANCES) {
      for (const accent of ACCENTS) {
        it(`${pack.id} / ${appearance} / ${accent}`, () => {
          const tokens = palette(pack.id, appearance, accent);
          const label = `${pack.id}/${appearance}/${accent}`;
          const ratio = (foreground: string, background: string): number =>
            contrastRatio(tokens[foreground] ?? "", tokens[background] ?? "");

          expect(ratio("--ink", "--bg"), `${label} primary text`).toBeGreaterThanOrEqual(7);
          expect(ratio("--ink", "--surface"), `${label} text on surface`).toBeGreaterThanOrEqual(7);
          expect(ratio("--ink-2", "--surface-2"), `${label} secondary text`).toBeGreaterThanOrEqual(4.5);
          expect(ratio("--ink-3", "--surface-2"), `${label} tertiary text`).toBeGreaterThanOrEqual(4.5);
          expect(ratio("--accent", "--surface-2"), `${label} accent text`).toBeGreaterThanOrEqual(4.5);
          expect(
            ratio("--accent-contrast", "--accent"),
            `${label} text on accent`,
          ).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});
