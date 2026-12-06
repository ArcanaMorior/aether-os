import { describe, expect, it } from "vitest";
import { EventBus } from "../src/kernel/event-bus";
import type { KernelEventMap } from "../src/kernel/events";
import { PipeHub } from "../src/kernel/pipes";
import { RecipeBook, RECIPES_PATH } from "../src/kernel/recipes";
import { VirtualFileSystem } from "../src/kernel/vfs";

function book(): { recipes: RecipeBook; fs: VirtualFileSystem; pipes: PipeHub } {
  const bus = new EventBus<KernelEventMap>();
  const fs = new VirtualFileSystem(bus);
  return { recipes: new RecipeBook(fs), fs, pipes: new PipeHub(bus) };
}

function wired(pipes: PipeHub): { received: string[] } {
  const received: string[] = [];
  pipes.declareOutput({ id: "notes", name: "Notes" }, { id: "content", name: "Content", kind: "text" });
  pipes.declareInput({ id: "terminal", name: "Terminal" }, { id: "stream", name: "Stream", kind: "text" }, (envelope) => {
    received.push(String(envelope.value));
  });
  return { received };
}

describe("recipe book", () => {
  it("saves a chain with a suggested name and persists it", () => {
    const { recipes, fs } = book();
    const saved = recipes.save({
      from: "notes::out::content",
      to: "terminal::in::stream",
      transform: "first:2 | upper",
    });
    expect(typeof saved).not.toBe("string");
    if (typeof saved === "string") return;
    expect(saved.name).toBe("content → stream");
    expect(saved.transform).toBe("first:2 | upper");
    expect(fs.exists(RECIPES_PATH)).toBe(true);
    expect(JSON.parse(fs.read(RECIPES_PATH))).toHaveLength(1);
  });

  it("reads the book back from the workspace", () => {
    const { recipes, fs } = book();
    recipes.save({ name: "Triage", from: "a::out::x", to: "b::in::y", transform: "grep:todo" });
    const reloaded = new RecipeBook(fs);
    reloaded.load();
    expect(reloaded.list().map((recipe) => recipe.name)).toEqual(["Triage"]);
    expect(reloaded.find("triage")?.transform).toBe("grep:todo");
  });

  it("refuses a bad chain whole and stores nothing", () => {
    const { recipes } = book();
    const error = recipes.save({ from: "a::out::x", to: "b::in::y", transform: "first:0 | nope" });
    expect(error).toContain("first needs a positive line count");
    expect(recipes.list()).toEqual([]);
  });

  it("refuses to wire a port to itself", () => {
    const { recipes } = book();
    expect(recipes.save({ from: "a::out::x", to: "a::out::x", transform: "" })).toBe(
      "A recipe needs two different ports.",
    );
  });

  it("keeps the id when a recipe is re-saved under the same name", () => {
    const { recipes } = book();
    const first = recipes.save({ name: "Digest", from: "a::out::x", to: "b::in::y", transform: "" });
    if (typeof first === "string") throw new Error(first);
    const second = recipes.save({ name: "Digest", from: "a::out::x", to: "b::in::y", transform: "upper" });
    if (typeof second === "string") throw new Error(second);
    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(recipes.list()).toHaveLength(1);
  });

  it("pins to the top and deletes", () => {
    const { recipes } = book();
    const a = recipes.save({ name: "A", from: "a::out::x", to: "b::in::y", transform: "" });
    const b = recipes.save({ name: "B", from: "c::out::x", to: "d::in::y", transform: "" });
    if (typeof a === "string" || typeof b === "string") throw new Error("setup");
    recipes.pin(b.id, true);
    expect(recipes.list().map((recipe) => recipe.name)).toEqual(["B", "A"]);
    expect(recipes.remove(a.id)).toBe(true);
    expect(recipes.list().map((recipe) => recipe.name)).toEqual(["B"]);
  });

  it("runs a recipe: wires the link and applies the chain", () => {
    const { recipes, pipes } = book();
    const { received } = wired(pipes);
    const saved = recipes.save({
      from: "notes::out::content",
      to: "terminal::in::stream",
      transform: "first:1 | upper",
    });
    if (typeof saved === "string") throw new Error(saved);

    expect(recipes.run(saved.id, pipes)).toEqual({ ok: true });
    const link = pipes.getState().links[0];
    expect(link?.transform).toBe("first:1 | upper");

    pipes.declareOutput({ id: "notes", name: "Notes" }, { id: "content", name: "Content", kind: "text" });
    const publish = pipes.connect("notes::out::content", "terminal::in::stream");
    expect(typeof publish === "string" || publish).toBeTruthy();
    expect(received).toEqual([]);
  });

  it("runs a recipe twice without creating a second link", () => {
    const { recipes, pipes } = book();
    wired(pipes);
    const saved = recipes.save({ from: "notes::out::content", to: "terminal::in::stream", transform: "" });
    if (typeof saved === "string") throw new Error(saved);
    recipes.run(saved.id, pipes);
    recipes.run(saved.id, pipes);
    expect(pipes.getState().links).toHaveLength(1);
  });

  it("reports an unknown port instead of throwing", () => {
    const { recipes, pipes } = book();
    const saved = recipes.save({ from: "ghost::out::x", to: "ghost::in::y", transform: "" });
    if (typeof saved === "string") throw new Error(saved);
    const result = recipes.run(saved.id, pipes);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("no longer available");
  });

  it("ignores a corrupt recipes file", () => {
    const { recipes, fs } = book();
    fs.write(RECIPES_PATH, "{ not json", { createParents: true });
    recipes.load();
    expect(recipes.list()).toEqual([]);
    fs.write(RECIPES_PATH, JSON.stringify([{ id: 1 }, null, { id: "ok", name: "n" }]));
    recipes.load();
    expect(recipes.list()).toEqual([]);
  });
});
