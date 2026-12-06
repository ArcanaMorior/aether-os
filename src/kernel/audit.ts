/**
 * The audit trail: every write, and who is responsible for it.
 *
 * No desktop tells you *why* a file changed. Here every mutation happens through
 * one kernel method, so the cause can be carried with it: a person typing, a
 * rule firing, a linked session, a recipe, an import. "Why did this line
 * appear?" becomes a question with an answer.
 */
export type CauseSource = "user" | "rule" | "link" | "recipe" | "import" | "mount" | "system";

export interface Cause {
  source: CauseSource;
  /** Rule or recipe name, when there is one. */
  name?: string;
  /** Module id for app-initiated writes. */
  app?: string;
  /**
   * The audit entry whose write caused this one. This is what turns `why` from a
   * line into a genealogy: a rule's write points at the save that fired it, and
   * that save points at whatever wrote before it.
   */
  parentId?: number;
}

export interface AuditEntry {
  id: number;
  at: number;
  path: string;
  kind: string;
  bytes: number;
  cause: Cause;
}

const MAX_ENTRIES = 300;

export class AuditLog {
  private entries: AuditEntry[] = [];
  private nextId = 1;

  record(input: { at: number; path: string; kind: string; bytes: number; cause: Cause }): AuditEntry {
    const entry: AuditEntry = {
      id: this.nextId++,
      at: input.at,
      path: input.path,
      kind: input.kind,
      bytes: input.bytes,
      cause: input.cause,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    return entry;
  }

  /** Newest first, optionally filtered by a path substring. */
  recent(limit = 40, pathFilter = ""): AuditEntry[] {
    const filter = pathFilter.trim().toLowerCase();
    const out: AuditEntry[] = [];
    for (let i = this.entries.length - 1; i >= 0 && out.length < limit; i -= 1) {
      const entry = this.entries[i];
      if (!entry) continue;
      if (filter && !entry.path.toLowerCase().includes(filter)) continue;
      out.push(entry);
    }
    return out;
  }

  /** The most recent entry id, for attribution of what comes next. */
  lastId(): number | null {
    return this.entries.length > 0 ? (this.entries[this.entries.length - 1]?.id ?? null) : null;
  }

  /**
   * Walks a chain back to its origin, oldest last. Bounded: a genealogy is a
   * breadcrumb, not a proof.
   */
  ancestors(id: number, depth = 4): AuditEntry[] {
    const out: AuditEntry[] = [];
    let current = this.entries.find((entry) => entry.id === id);
    for (let step = 0; step < depth && current?.cause.parentId !== undefined; step += 1) {
      const parent = this.entries.find((entry) => entry.id === current?.cause.parentId);
      if (!parent) break;
      out.push(parent);
      current = parent;
    }
    return out;
  }

  /** Every cause that touched a path, newest first. */
  forPath(path: string, limit = 20): AuditEntry[] {
    return this.recent(limit, path);
  }

  clear(): void {
    this.entries = [];
  }

  get size(): number {
    return this.entries.length;
  }
}

/** A short, human label for a cause. */
export function causeLabel(cause: Cause): string {
  switch (cause.source) {
    case "user":
      return "you";
    case "rule":
      return cause.name ? `rule · ${cause.name}` : "rule";
    case "link":
      return "another session";
    case "recipe":
      return cause.name ? `recipe · ${cause.name}` : "recipe";
    case "import":
      return "workspace import";
    case "mount":
      return "mounted folder";
    default:
      return cause.app ? `module · ${cause.app}` : "system";
  }
}
