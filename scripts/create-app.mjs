#!/usr/bin/env node
/**
 * Scaffolds a working AETHER module from templates/app.
 *
 * The templates keep a `.template` suffix so no editor or type checker treats
 * them as source: they hold `__NAME__` placeholders and only become real code
 * once this script writes them under src/apps/.
 * Usage: npm run new:app <kebab-case-name>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const name = (process.argv[2] ?? "").trim().toLowerCase();

if (!/^[a-z][a-z0-9-]{1,24}$/.test(name)) {
  console.error("Usage: npm run new:app <name>");
  console.error("Name must be kebab-case, 2–25 chars, starting with a letter.");
  process.exit(1);
}

const target = join(root, "src", "apps", name);
if (existsSync(target)) {
  console.error(`Refusing to overwrite existing module: src/apps/${name}`);
  process.exit(1);
}

const title = name
  .split("-")
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(" ");
const tagline = `A generated AETHER module. Replace this line with its purpose.`;

const index = readFileSync(join(root, "templates", "app", "index.ts.template"), "utf8")
  .replaceAll("__TITLE__", title)
  .replaceAll("__TAGLINE__", tagline)
  .replaceAll("__NAME__", name);
const css = readFileSync(join(root, "templates", "app", "app.css.template"), "utf8");

mkdirSync(target, { recursive: true });
writeFileSync(join(target, "index.ts"), index);
writeFileSync(join(target, `${name}.css`), css);

console.log(`\nCreated src/apps/${name}/`);
console.log("\nRegister it in src/apps/registry.ts:\n");
console.log(`  {
    id: "${name}",
    name: "${title}",
    tagline: "${tagline}",
    glyph: "spark",
    keywords: ["${name}"],
    load: () => import("@/apps/${name}").then((m) => m.module),
  },`);
console.log("\nThen run npm run dev. The module gets an intent, a rail entry and Alt+N.");
