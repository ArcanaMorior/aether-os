import { afterEach, describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { attachLiveRecipes } from "../src/kernel/live";
import { PipeHub } from "../src/kernel/pipes";
import { RecipeBook } from "../src/kernel/recipes";
import { VirtualFileSystem } from "../src/kernel/vfs";
import type { Kernel } from "../src/kernel/kernel";

/**
 * The live runner needs a kernel-shaped surface: pipes, recipes, a map to
 * record into and an event to emit. That is a small enough contract to stand in
 * for, and it keeps the test free of DOM and storage.
 */
function harness() {
  const bus = new EventBus<KernelEventMap>();
  const fs = new VirtualFileSystem(bus);
  const pipes = new PipeHub(bus);
  const recipes = new RecipeBook(fs);
  const recorded: Array<{ id: string; preview: string | null }> = [];
  const events: Array<KernelEventMap["recipe:live"]> = [];
  bus.on("recipe:live", (payload) => events.push(payload));

  const kernel = {
    pipes,
    recipes,
    recordLive: (id: string, preview: string | null) => {
      recorded.push({ id, preview });
      const recipe = recipes.get(id);
      bus.emit("recipe:live", {
        id,
        name: recipe?.name ?? id,
        preview: preview ?? "",
        at: Date.now(),
        filtered: preview === null,
      });
    },
  } as unknown as Kernel;

  const publish = pipes.declareOutput({ id: "notes", name: "Notes" }, { id: "content", name: "Content", kind: "text" });
  const detach = attachLiveRecipes(kernel);
  return { bus, pipes, recipes, publish, detach, recorded, events };
}

let detach: (() => void) | null = null;
afterEach(() => {
  detach?.();
  detach = null;
});

describe("live recipes", () => {
  it("applies the chain on every publish, with no target module open", () => {
    const h = harness();
    detach = h.detach;
    const saved = h.recipes.save({
      name: "Todos",
      from: "notes::out::content",
      to: "digest::in::pattern",
      transform: "grep:todo | upper",
    });
    if (typeof saved === "string") throw new Error(saved);
    h.recipes.setLive(saved.id, true);

    h.publish("TODO: ship it\nnothing here");
    expect(h.recorded.at(-1)).toEqual({ id: saved.id, preview: "TODO: SHIP IT" });
    expect(h.events.at(-1)?.filtered).toBe(false);

    h.publish("quiet");
    expect(h.events.at(-1)?.filtered).toBe(true);
    expect(h.recorded.at(-1)?.preview).toBeNull();
  });

  it("ignores recipes that are not live, and other sources", () => {
    const h = harness();
    detach = h.detach;
    const idle = h.recipes.save({ name: "Idle", from: "notes::out::content", to: "x::in::y", transform: "upper" });
    if (typeof idle === "string") throw new Error(idle);
    const other = h.recipes.save({ name: "Other", from: "lab::out::channel", to: "x::in::y", transform: "upper" });
    if (typeof other === "string") throw new Error(other);
    h.recipes.setLive(other.id, true);

    h.publish("hello");
    expect(h.recorded).toEqual([]);
  });

  it("stops when the flow is switched off", () => {
    const h = harness();
    detach = h.detach;
    const saved = h.recipes.save({ name: "Flow", from: "notes::out::content", to: "x::in::y", transform: "upper" });
    if (typeof saved === "string") throw new Error(saved);
    h.recipes.setLive(saved.id, true);
    h.publish("one");
    expect(h.recorded).toHaveLength(1);

    h.recipes.setLive(saved.id, false);
    h.publish("two");
    expect(h.recorded).toHaveLength(1);
  });

  it("keeps the live flag in the workspace with the recipe", () => {
    const bus = new EventBus<KernelEventMap>();
    const fs = new VirtualFileSystem(bus);
    const first = new RecipeBook(fs);
    const saved = first.save({ name: "Persisted", from: "a::out::x", to: "b::in::y", transform: "upper" });
    if (typeof saved === "string") throw new Error(saved);
    first.setLive(saved.id, true);

    // A new session reads the same workspace back.
    const second = new RecipeBook(fs);
    second.load();
    expect(second.liveRecipes().map((recipe) => recipe.name)).toEqual(["Persisted"]);
    expect(second.get(saved.id)?.live).toBe(true);
  });
});
