/**
 * Recipes: a pipe that outlives the session.
 *
 * A link is a wire; a recipe is a *tool* — a named source → operators → sink
 * composition that can be run tomorrow from the intent bar. Recipes live in the
 * workspace (`/system/recipes.json`), so they export with it, travel in a
 * bundle, and appear in the timeline like any other state.
 */
import type { VirtualFileSystem } from "./vfs";
import { parseTransform } from "./pipe-ops";
import type { PipeHub } from "./pipes";
import { uid } from "@/shared/util";
import { logWarn } from "@/shared/log";

export const RECIPES_PATH = "/system/recipes.json";

export interface PipeRecipe {
  id: string;
  name: string;
  from: string;
  to: string;
  transform: string;
  createdAt: number;
  pinned: boolean;
  /** Live recipes re-run on every source publish, with no target module open. */
  live: boolean;
}

export interface RecipeInput {
  name?: string;
  from: string;
  to: string;
  transform: string;
}

export interface RecipeRunResult {
  ok: boolean;
  error?: string;
}

export class RecipeBook {
  private recipes = new Map<string, PipeRecipe>();

  constructor(
    private readonly fs: VirtualFileSystem,
    /** Called after every change, so surfaces can follow without polling. */
    private readonly onChange: () => void = () => undefined,
  ) {}

  list(): PipeRecipe[] {
    return [...this.recipes.values()].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
  }

  get(id: string): PipeRecipe | undefined {
    return this.recipes.get(id);
  }

  find(name: string): PipeRecipe | undefined {
    const wanted = name.trim().toLowerCase();
    if (!wanted) return undefined;
    return (
      this.list().find((recipe) => recipe.name.toLowerCase() === wanted) ??
      this.list().find((recipe) => recipe.name.toLowerCase().includes(wanted))
    );
  }

  /** Reads the book from the workspace. Corrupt data is ignored, not fatal. */
  load(): void {
    this.recipes.clear();
    if (!this.fs.exists(RECIPES_PATH)) return;
    try {
      const parsed: unknown = JSON.parse(this.fs.read(RECIPES_PATH));
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (!isRecipe(item)) continue;
        this.recipes.set(item.id, { ...item, live: item.live === true, pinned: item.pinned === true });
      }
    } catch (error) {
      logWarn("[aether] recipes could not be read", error);
    }
    this.onChange();
  }

  save(input: RecipeInput): PipeRecipe | string {
    const parsed = parseTransform(input.transform);
    if (!parsed.ok) return parsed.errors.join("; ");
    if (input.from === input.to) return "A recipe needs two different ports.";
    const name = (input.name ?? "").trim() || this.suggestName(input.from, input.to);
    const existing = this.list().find((recipe) => recipe.name.toLowerCase() === name.toLowerCase());
    const recipe: PipeRecipe = {
      id: existing?.id ?? uid("recipe"),
      name,
      from: input.from,
      to: input.to,
      transform: parsed.source,
      createdAt: existing?.createdAt ?? Date.now(),
      pinned: existing?.pinned ?? false,
      live: existing?.live ?? false,
    };
    this.recipes.set(recipe.id, recipe);
    this.persist();
    this.onChange();
    return recipe;
  }

  remove(id: string): boolean {
    const removed = this.recipes.delete(id);
    if (removed) {
      this.persist();
      this.onChange();
    }
    return removed;
  }

  setLive(id: string, live: boolean): boolean {
    const recipe = this.recipes.get(id);
    if (!recipe) return false;
    recipe.live = live;
    this.persist();
    this.onChange();
    return true;
  }

  liveRecipes(): PipeRecipe[] {
    return this.list().filter((recipe) => recipe.live);
  }

  pin(id: string, pinned: boolean): boolean {
    const recipe = this.recipes.get(id);
    if (!recipe) return false;
    recipe.pinned = pinned;
    this.persist();
    this.onChange();
    return true;
  }

  /** Wires a recipe into the live hub, replacing an identical link if needed. */
  run(id: string, pipes: PipeHub): RecipeRunResult {
    const recipe = this.recipes.get(id);
    if (!recipe) return { ok: false, error: "Unknown recipe." };
    const state = pipes.getState();
    for (const link of state.links) {
      if (link.from === recipe.from && link.to === recipe.to) {
        const error = pipes.setTransform(link.id, recipe.transform);
        return error ? { ok: false, error } : { ok: true };
      }
    }
    const link = pipes.connect(recipe.from, recipe.to);
    if (typeof link === "string") return { ok: false, error: link };
    const error = pipes.setTransform(link.id, recipe.transform);
    return error ? { ok: false, error } : { ok: true };
  }

  private suggestName(from: string, to: string): string {
    const label = (key: string): string => key.split("::").pop() ?? key;
    const base = `${label(from)} → ${label(to)}`;
    if (!this.list().some((recipe) => recipe.name === base)) return base;
    for (let n = 2; n < 100; n += 1) {
      const candidate = `${base} #${n}`;
      if (!this.list().some((recipe) => recipe.name === candidate)) return candidate;
    }
    return `${base} #${Date.now()}`;
  }

  private persist(): void {
    const payload = JSON.stringify(this.list(), null, 2);
    try {
      this.fs.write(RECIPES_PATH, payload, { createParents: true });
    } catch (error) {
      logWarn("[aether] recipes could not be saved", error);
    }
  }
}

function isRecipe(value: unknown): value is PipeRecipe {
  if (!value || Object.prototype.toString.call(value) !== "[object Object]") return false;
  const candidate = value as Partial<PipeRecipe>;
  return (
    Object.prototype.toString.call(candidate.id) === "[object String]" &&
    Object.prototype.toString.call(candidate.name) === "[object String]" &&
    Object.prototype.toString.call(candidate.from) === "[object String]" &&
    Object.prototype.toString.call(candidate.to) === "[object String]" &&
    Object.prototype.toString.call(candidate.transform) === "[object String]"
  );
}
