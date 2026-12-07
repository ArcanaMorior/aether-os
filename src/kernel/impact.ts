/**
 * Consequences before.
 *
 * `why` answers "what caused this". This answers the mirror question, which is
 * the one that matters a second *before* you press delete: **what depends on
 * it**. The graph is already here — the index knows the links, the rule book
 * knows the patterns, the lenses know the queries — so the answer costs a scan
 * over a few hundred documents and no new state at all.
 *
 * It is deliberately generous: a false positive costs one extra line in a
 * warning, a false negative costs a broken link you find a week later.
 */
import type { Lens } from "./lenses";
import type { PipeRecipe } from "./recipes";
import type { Rule } from "./rules";

export interface Impact {
  path: string;
  /** Files whose text links to this path. */
  inbound: string[];
  /** Rules that read or write this path. */
  rules: string[];
  /** Lenses whose query names this path. */
  lenses: string[];
  /** Recipes that route this path. */
  recipes: string[];
  total: number;
}

export interface ImpactSources {
  index: { referencesTo: (path: string, limit?: number) => string[] };
  rules?: { list: () => Rule[] };
  lenses?: { list: () => Lens[] };
  recipes?: { list: () => PipeRecipe[] };
}

/** `*` matches one segment, `**` any tail. Enough to compare a rule's pattern. */
function patternCovers(pattern: string, path: string): boolean {
  if (!pattern) return false;
  if (pattern === path) return true;
  const tail = pattern.replace(/\/?\*\*$/, "").replace(/\/\*$/, "");
  if (tail !== pattern) return tail === "" || path === tail || path.startsWith(`${tail}/`);
  return false;
}

function mentions(query: string, path: string, name: string): boolean {
  if (query.includes(path)) return true;
  // `name` alone is how people write a link: `](../Chapter 1.md)`.
  return name.length > 2 && query.includes(name);
}

export function impactOf(path: string, sources: ImpactSources): Impact {
  const name = path.split("/").pop() ?? path;
  const inbound = sources.index.referencesTo(path, 5);

  const rules = (sources.rules?.list() ?? [])
    .filter((rule) => {
      if (patternCovers(rule.when.path ?? "", path)) return true;
      return rule.actions.some(
        (action) =>
          (action.kind === "append" || action.kind === "write") &&
          patternCovers(action.path, path),
      );
    })
    .map((rule) => rule.name);

  const lenses = (sources.lenses?.list() ?? [])
    .filter((lens) => mentions(lens.query, path, name))
    .map((lens) => lens.name);

  const recipes = (sources.recipes?.list() ?? [])
    .filter(
      (recipe) =>
        recipe.from === path ||
        recipe.to === path ||
        mentions(recipe.transform, path, name),
    )
    .map((recipe) => recipe.name);

  return {
    path,
    inbound,
    rules,
    lenses,
    recipes,
    total: inbound.length + rules.length + lenses.length + recipes.length,
  };
}

/** The one sentence a confirmation needs. Empty when nothing depends on it. */
export function impactSummary(impact: Impact): string[] {
  const lines: string[] = [];
  if (impact.inbound.length > 0) lines.push(`${impact.inbound.length} link(s)`);
  if (impact.rules.length > 0) lines.push(`${impact.rules.length} rule(s)`);
  if (impact.lenses.length > 0) lines.push(`${impact.lenses.length} lens(es)`);
  if (impact.recipes.length > 0) lines.push(`${impact.recipes.length} recipe(s)`);
  return lines;
}
