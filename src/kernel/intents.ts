import type { IntentGroup } from "@/shared/types";
import { fuzzyBest } from "@/shared/fuzzy";

export interface IntentCommand {
  id: string;
  title: string;
  detail?: string;
  group: IntentGroup;
  keywords?: string[];
  glyph?: string;
  shortcut?: string;
  /** Enables `new note <title>` style verb parsing. */
  prefix?: string;
  /** Higher wins when the query is empty. */
  priority?: number;
  run: (arg: string) => void | Promise<void>;
}

export interface IntentResult {
  command: IntentCommand;
  score: number;
  /** Character indices in `command.title` to highlight. */
  indices: number[];
  arg?: string;
}

export interface IntentProvider {
  id: string;
  search: (query: string) => IntentResult[];
}

/**
 * Registry + ranking engine. Providers (files, processes) contribute live
 * results without the registry knowing anything about them.
 */
export class IntentRegistry {
  private commands = new Map<string, IntentCommand>();
  private providers = new Map<string, IntentProvider>();

  register(command: IntentCommand): () => void {
    this.commands.set(command.id, command);
    return () => {
      if (this.commands.get(command.id) === command) this.commands.delete(command.id);
    };
  }

  registerProvider(provider: IntentProvider): () => void {
    this.providers.set(provider.id, provider);
    return () => this.providers.delete(provider.id);
  }

  get(id: string): IntentCommand | undefined {
    return this.commands.get(id);
  }

  all(): IntentCommand[] {
    return [...this.commands.values()];
  }

  search(input: string, limit = 8): IntentResult[] {
    const query = input.trim();
    const lower = query.toLowerCase();
    const results: IntentResult[] = [];
    const matchedPrefixes = new Set<string>();

    if (query) {
      for (const command of this.commands.values()) {
        const prefix = command.prefix?.toLowerCase();
        if (prefix && (lower === prefix || lower.startsWith(`${prefix} `))) {
          const arg = lower === prefix ? "" : query.slice(command.prefix?.length ?? 0).trim();
          results.push({ command, score: 1000, indices: [], arg });
          matchedPrefixes.add(command.id);
        }
      }
    }

    for (const command of this.commands.values()) {
      if (matchedPrefixes.has(command.id)) continue;
      if (!query) {
        results.push({ command, score: command.priority ?? 0, indices: [] });
        continue;
      }
      const match = fuzzyBest(query, command.title, command.keywords);
      if (match) results.push({ command, score: match.score, indices: match.indices });
    }

    if (query) {
      for (const provider of this.providers.values()) {
        try {
          results.push(...provider.search(query));
        } catch (error) {
          console.error(`[aether] intent provider "${provider.id}" failed`, error);
        }
      }
    }

    const deduped = new Map<string, IntentResult>();
    for (const result of results) {
      const current = deduped.get(result.command.id);
      if (!current || result.score > current.score) deduped.set(result.command.id, result);
    }

    return [...deduped.values()]
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const priority = (b.command.priority ?? 0) - (a.command.priority ?? 0);
        if (priority !== 0) return priority;
        return a.command.title.localeCompare(b.command.title);
      })
      .slice(0, limit);
  }
}
