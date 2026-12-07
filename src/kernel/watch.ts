/**
 * Directives: a line in a note that becomes an instrument.
 *
 * Write this in any note —
 *
 *     #watch state:open tag:oggi
 *
 * — and that query appears in the dock, live, refreshing when the workspace
 * changes. Delete the line and the instrument leaves with it. No panel, no
 * configuration: the note *is* the instrument, which is the closest thing to
 * telepathy this system can honestly offer (and it is entirely visible: the
 * lens carries what wrote it).
 *
 * Attached after boot, like the rule runner and the live recipes: nothing on the
 * first paint depends on a subscription.
 */
import { mediaOf } from "./vfs";
import { t } from "@/shared/i18n";
import type { Kernel } from "./kernel";

/** The tag people write. Kept in one place so the docs and the parser agree. */
export const WATCH_TAG = "#watch";

const DIRECTIVE = /(?:^|\s)#watch\s+(.+)$/;
const FENCE = /^\s*(```|~~~)/;
const MAX_QUERY = 160;
const MAX_SCAN_BYTES = 400_000;

/**
 * The queries a text asks for. Fenced code is ignored: a note *about* the
 * feature must not switch the feature on.
 */
export function watchQueries(text: string): string[] {
  const out: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const match = DIRECTIVE.exec(line);
    if (!match) continue;
    const query = (match[1] ?? "").trim().slice(0, MAX_QUERY);
    if (!query) continue;
    if (!out.includes(query)) out.push(query);
  }
  return out;
}

function listTextFiles(kernel: Kernel): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: Array<{ name: string; kind: string }>;
    try {
      entries = kernel.fs.list(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = dir === "/" ? `/${entry.name}` : `${dir}/${entry.name}`;
      // The kernel's own books are not content: a directive there is a bug.
      if (path === "/system" || path.startsWith("/system/")) continue;
      if (entry.kind === "dir") {
        walk(path);
        continue;
      }
      const media = mediaOf(path);
      if (media === "markdown" || media === "text") out.push(path);
    }
  };
  walk("/");
  return out;
}

export function attachWatches(kernel: Kernel): () => void {
  /** query → the files that ask for it. */
  const wanted = new Map<string, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let warned = false;

  const readQueries = (path: string): string[] => {
    const node = kernel.fs.stat(path);
    if (!node || node.kind !== "file") return [];
    const media = mediaOf(path);
    if (media !== "markdown" && media !== "text") return [];
    if (node.content.length > MAX_SCAN_BYTES) return [];
    try {
      return watchQueries(kernel.fs.read(path));
    } catch {
      return [];
    }
  };

  const scan = (path: string): void => {
    for (const [query, files] of wanted) {
      const remaining = new Set(files);
      remaining.delete(path);
      if (remaining.size === 0) wanted.delete(query);
      else wanted.set(query, remaining);
    }
    for (const query of readQueries(path)) {
      const files = wanted.get(query) ?? new Set<string>();
      files.add(path);
      wanted.set(query, files);
    }
  };

  /** Create what is asked for, remove what nobody asks for. Idempotent. */
  const reconcile = (): void => {
    for (const [query, files] of wanted) {
      if (files.size === 0) {
        wanted.delete(query);
        continue;
      }
      const existing = kernel.lenses.list().find(
        (lens) => lens.origin === "watch" && lens.query === query,
      );
      if (existing) continue;
      const saved = kernel.lenses.save({
        name: query.slice(0, 40),
        query,
        origin: "watch",
        limit: 6,
      });
      if (typeof saved === "string" && !warned) {
        warned = true;
        kernel.notify(
          t("A note asked to watch “{query}”, but there is no room for another lens.", { query }),
          "warn",
        );
      }
    }

    for (const lens of kernel.lenses.list()) {
      if (lens.origin !== "watch") continue;
      if (wanted.has(lens.query)) continue;
      kernel.lenses.remove(lens.id);
    }
  };

  const schedule = (): void => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      reconcile();
    }, 140);
  };

  for (const path of listTextFiles(kernel)) {
    for (const query of readQueries(path)) {
      const files = wanted.get(query) ?? new Set<string>();
      files.add(path);
      wanted.set(query, files);
    }
  }
  // A stale lens from a previous session whose directive is gone leaves now.
  reconcile();

  const off = kernel.bus.on("fs:change", (change) => {
    if (change.type === "move") {
      // Cheap and correct: a move changes two paths we did not get told about.
      wanted.clear();
      for (const path of listTextFiles(kernel)) {
        for (const query of readQueries(path)) {
          const files = wanted.get(query) ?? new Set<string>();
          files.add(path);
          wanted.set(query, files);
        }
      }
    } else if (change.path) {
      scan(change.path);
    }
    schedule();
  });

  return () => {
    off();
    if (timer !== undefined) clearTimeout(timer);
  };
}
