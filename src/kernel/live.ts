/**
 * The live-recipe runner.
 *
 * Loaded after boot, not with it: a live flow is a tool you switched on, and
 * nothing on the first paint depends on it. What stays in the kernel is the map
 * of last outputs; the machinery to fill it lives here.
 */
import type { Kernel } from "./kernel";
import { applyTransform, parseTransform, type PipeOp } from "./pipe-ops";

const PREVIEW_LIMIT = 120;

function previewOf(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= PREVIEW_LIMIT ? flat : `${flat.slice(0, PREVIEW_LIMIT - 1)}…`;
}

/** Starts watching publishes. Returns the disposer. */
export function attachLiveRecipes(kernel: Kernel): () => void {
  const compiled = new Map<string, PipeOp[]>();

  const opsFor = (id: string, transform: string): PipeOp[] | null => {
    const key = `${id}:${transform}`;
    const cached = compiled.get(key);
    if (cached) return cached;
    const parsed = parseTransform(transform);
    if (!parsed.ok) return null;
    compiled.set(key, parsed.ops);
    return parsed.ops;
  };

  return kernel.pipes.tapOutputs((fromKey, envelope) => {
    const recipes = kernel.recipes.liveRecipes();
    if (recipes.length === 0) return;
    for (const recipe of recipes) {
      if (recipe.from !== fromKey) continue;
      const ops = opsFor(recipe.id, recipe.transform);
      if (!ops) continue;
      const text = typeof envelope.value === "string" ? envelope.value : envelope.preview;
      const result = applyTransform(ops, text);
      kernel.recordLive(recipe.id, result === null ? null : previewOf(result));
    }
  });
}
