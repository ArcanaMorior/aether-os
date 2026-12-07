/**
 * Lenses: a query pinned to the stage.
 *
 * The index can already answer `tag:#oggi state:open`. A lens is that answer
 * kept in view: a saved query rendered as a surface, refreshing itself when the
 * workspace changes. No module, no framework — the smallest thing that turns an
 * invisible power into something you see.
 */
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";
import { uid } from "@/shared/util";

export const LENSES_PATH = "/system/lenses.json";

export type LensKind = "list" | "count";

/**
 * Where a lens came from. `watch` means a line in a note owns it: it appears
 * when the directive is written and leaves when the directive goes. A lens
 * nobody asked for should never outlive the sentence that asked.
 */
export type LensOrigin = "watch";

export interface Lens {
  id: string;
  name: string;
  query: string;
  kind: LensKind;
  limit: number;
  createdAt: number;
  origin?: LensOrigin;
}

export interface LensInput {
  name?: string;
  query: string;
  kind?: LensKind;
  limit?: number;
  origin?: LensOrigin;
}

const MAX_LENSES = 12;

const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === "[object String]";
const isNumber = (value: unknown): value is number => Object.prototype.toString.call(value) === "[object Number]";

export class LensBook {
  private lenses = new Map<string, Lens>();

  constructor(
    private readonly fs: VirtualFileSystem,
    private readonly onChange: () => void = () => undefined,
  ) {}

  list(): Lens[] {
    return [...this.lenses.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  get(id: string): Lens | undefined {
    return this.lenses.get(id);
  }

  find(name: string): Lens | undefined {
    const wanted = name.trim().toLowerCase();
    if (!wanted) return undefined;
    return this.list().find((lens) => lens.name.toLowerCase() === wanted);
  }

  save(input: LensInput): Lens | string {
    const query = input.query.trim();
    if (!query) return "A lens needs a query.";
    const name = (input.name ?? query).trim().slice(0, 40);
    const existing = this.find(name);
    if (!existing && this.lenses.size >= MAX_LENSES) {
      return `At most ${MAX_LENSES} lenses: remove one first.`;
    }
    const lens: Lens = {
      id: existing?.id ?? uid("lens"),
      name,
      query: query.slice(0, 200),
      kind: input.kind === "count" ? "count" : "list",
      limit: Math.min(50, Math.max(1, input.limit ?? 8)),
      createdAt: existing?.createdAt ?? Date.now(),
      ...(input.origin ?? existing?.origin ? { origin: input.origin ?? existing?.origin } : {}),
    };
    this.lenses.set(lens.id, lens);
    this.persist();
    this.onChange();
    return lens;
  }

  remove(id: string): boolean {
    const removed = this.lenses.delete(id);
    if (removed) {
      this.persist();
      this.onChange();
    }
    return removed;
  }

  clear(): void {
    this.lenses.clear();
    this.persist();
    this.onChange();
  }

  load(): void {
    this.lenses.clear();
    if (this.fs.exists(LENSES_PATH)) {
      try {
        const parsed: unknown = JSON.parse(this.fs.read(LENSES_PATH));
        if (Array.isArray(parsed)) {
          for (const item of parsed as Array<Partial<Lens>>) {
            if (!item || !isText(item.id) || !isText(item.query)) continue;
            this.lenses.set(item.id, {
              id: item.id,
              name: isText(item.name) ? item.name : item.query,
              query: item.query,
              kind: item.kind === "count" ? "count" : "list",
              limit: isNumber(item.limit) ? item.limit : 8,
              createdAt: isNumber(item.createdAt) ? item.createdAt : 0,
              ...(item.origin === "watch" ? { origin: "watch" as const } : {}),
            });
          }
        }
      } catch (error) {
        logWarn("[aether] lenses could not be read", error);
      }
    }
    this.onChange();
  }

  private persist(): void {
    try {
      this.fs.write(LENSES_PATH, JSON.stringify(this.list(), null, 2), { createParents: true });
    } catch (error) {
      logWarn("[aether] lenses could not be saved", error);
    }
  }
}
