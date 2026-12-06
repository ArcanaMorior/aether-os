import type { IntentGroup } from "@/shared/types";
import { fuzzyBest } from "@/shared/fuzzy";
import { logWarn } from "@/shared/log";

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
  /** Alternative prefixes, e.g. the localised verb for the same command. */
  prefixAliases?: string[];
  /** Alternative spellings the command answers to, without the prefix. */
  titleAliases?: string[];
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
    // A silent overwrite loses a command; say it out loud instead.
    if (this.commands.has(command.id)) {
      logWarn(`[aether] intent "${command.id}" is registered twice; the last one wins`);
    }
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

    const prefixes = (command: IntentCommand): string[] =>
      [command.prefix, ...(command.prefixAliases ?? [])]
        .filter((item): item is string => typeof item === "string" && item.length > 0)
        .map((item) => item.toLowerCase());

    const parsePrefix = (
      command: IntentCommand,
      lower: string,
      original: string,
    ): string | null => {
      for (const prefix of prefixes(command)) {
        if (lower === prefix) return "";
        if (lower.startsWith(`${prefix} `)) {
          const at = original.toLowerCase().indexOf(prefix);
          return original.slice(at + prefix.length).trim();
        }
      }
      return null;
    };

    if (query) {
      for (const command of this.commands.values()) {
        const arg = parsePrefix(command, lower, query);
        if (arg !== null) {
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
      const aliasMatch =
        match ??
        command.titleAliases
          ?.map((alias) => fuzzyBest(query, alias))
          .find((candidate) => candidate !== null) ??
        null;
      if (aliasMatch) results.push({ command, score: aliasMatch.score, indices: aliasMatch.indices });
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
