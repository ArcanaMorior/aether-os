/**
 * Recall: the sentence you deleted is still here.
 *
 * The workspace index answers what *is*. When it finds nothing, this answers
 * what *was* — because the timeline already keeps every version of every file,
 * including the ones that no longer exist. You type a fragment you remember, the
 * bar says "in the past", and a dialog shows the exact version with the day it
 * existed and a button that brings it back as a copy.
 *
 * Three rules keep the magic honest:
 *
 * 1. **It only speaks when the present is silent.** If the live index has a hit,
 *    recall contributes nothing: a memory that answers over the real file is
 *    noise dressed as intelligence.
 * 2. **It never overwrites.** Bringing something back writes a *new* file, so the
 *    recovery cannot become the next loss.
 * 3. **It says when.** Every hit carries the day it existed; a memory without a
 *    date is a hallucination.
 */
import type { Kernel } from "@/kernel/kernel";
import type { IntentCommand, IntentResult } from "@/kernel/intents";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";
import "./recall.css";

const MIN_QUERY = 3;
/** Versions kept per path: enough to find a paragraph, not a git log. */
const MAX_VERSIONS_PER_PATH = 12;
/** Total characters scanned and kept, so recall cannot become a memory leak. */
const MAX_SCAN_CHARS = 1_500_000;
const MAX_VERSIONS_TOTAL = 900;

export interface Revision {
  path: string;
  /** When this version existed, in ms. */
  at: number;
  index: number;
  text: string;
}

function fmtDay(at: number, locale: string): string {
  try {
    return new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
  } catch {
    return new Date(at).toISOString().slice(0, 10);
  }
}

function around(text: string, needle: string): string {
  const lower = text.toLowerCase();
  const at = lower.indexOf(needle.toLowerCase());
  if (at < 0) return text.slice(0, 600);
  const lines = text.slice(Math.max(0, at - 400), at + 600).split("\n");
  if (lines.length <= 40) return lines.join("\n");
  const hitLine = text.slice(0, at).split("\n").length - 1;
  const start = Math.max(0, hitLine - 8);
  return text.split("\n").slice(start, start + 18).join("\n");
}

/** Every version the timeline remembers, newest last. Built once, kept warm. */
class PastIndex {
  private revisions = new Map<string, Revision[]>();
  private built = false;
  private chars = 0;
  private dirty = true;

  constructor(private readonly kernel: Kernel) {}

  invalidate(): void {
    this.dirty = true;
  }

  private build(): void {
    this.revisions.clear();
    this.chars = 0;
    const count = { total: 0 };
    for (const change of this.kernel.history.changes()) {
      if (change.nodeKind !== "file") continue;
      if (!change.text) continue;
      if (change.path.startsWith("/system/")) continue;
      // A directive that applies to the past must not recall the system's books.
      const list = this.revisions.get(change.path) ?? [];
      list.push({ path: change.path, at: change.at, index: change.index, text: change.text });
      while (list.length > MAX_VERSIONS_PER_PATH) list.shift();
      this.revisions.set(change.path, list);
      this.chars += change.text.length;
      count.total += 1;
      if (this.chars > MAX_SCAN_CHARS || count.total > MAX_VERSIONS_TOTAL) break;
    }
    this.built = true;
    this.dirty = false;
  }

  /** The newest version of each path that contains the fragment. */
  search(query: string): Revision[] {
    if (!this.built || this.dirty) this.build();
    const needle = query.trim();
    if (needle.length < MIN_QUERY) return [];
    const lower = needle.toLowerCase();
    const out: Revision[] = [];

    for (const [path, versions] of this.revisions) {
      const last = versions[versions.length - 1];
      if (!last) continue;
      const current = this.kernel.fs.exists(path) ? this.readMaybe(path) : null;
      // If today's file still has it, this is not a memory.
      if (current !== null && current.toLowerCase().includes(lower)) continue;
      for (let i = versions.length - 1; i >= 0; i -= 1) {
        const revision = versions[i];
        if (!revision) continue;
        if (!revision.text.toLowerCase().includes(lower)) continue;
        out.push(revision);
        break;
      }
    }

    return out.sort((a, b) => b.at - a.at).slice(0, 2);
  }

  private readMaybe(path: string): string | null {
    try {
      return this.kernel.fs.read(path);
    } catch {
      return null;
    }
  }
}

/** `Name (recovered).md`, then `(recovered 2)`, never an existing path. */
export function recoveredPath(kernel: Kernel, path: string): string {
  const slash = path.lastIndexOf("/");
  const dir = slash <= 0 ? "/" : path.slice(0, slash);
  const file = slash < 0 ? path : path.slice(slash + 1);
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : "";
  let candidate = `${dir === "/" ? "" : dir}/${stem} (recovered)${ext}`;
  let n = 2;
  while (kernel.fs.exists(candidate)) {
    candidate = `${dir === "/" ? "" : dir}/${stem} (recovered ${n})${ext}`;
    n += 1;
    if (n > 50) break;
  }
  return candidate;
}

function openRecovered(kernel: Kernel, revision: Revision, needle: string): void {
  const existing = document.querySelector<HTMLDialogElement>(".recall-dialog");
  if (existing) closeModal(existing);

  const target = kernel.fs.exists(revision.path)
    ? recoveredPath(kernel, revision.path)
    : revision.path;
  const excerpt = el("pre", {
    className: "recall-text mono",
    text: around(revision.text, needle || revision.text.slice(0, 40)),
  });

  const bring = el("button", {
    className: "btn",
    text: t("Bring it back"),
    attrs: { type: "button", "data-role": "recall-restore" },
  });
  const closeBtn = el("button", {
    className: "btn",
    text: t("Close"),
    attrs: { type: "button" },
  });

  const dialog = el("dialog", { className: "recall-dialog aether-dialog" }, [
    el("header", { className: "recall-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("From the past") }),
        el("h2", { className: "recall-title mono", text: revision.path }),
        el("p", {
          className: "recall-lede",
          text: t("This version existed on {when}. Today's file no longer has it.", {
            when: fmtDay(revision.at, document.documentElement.lang || "en"),
          }),
        }),
      ]),
      el("button", {
        className: "icon-btn",
        html: icon("close", 16),
        attrs: { type: "button", "aria-label": t("Close recall") },
      }),
    ]),
    excerpt,
    el("footer", { className: "recall-foot" }, [
      el("span", {
        className: "recall-hint",
        text: t("It will be written as {path} — nothing is overwritten.", { path: target }),
      }),
      el("div", { className: "recall-actions" }, [closeBtn, bring]),
    ]),
  ]);

  const close = (): void => closeModal(dialog);
  (dialog.querySelector(".recall-head .icon-btn") as HTMLElement | null)?.addEventListener(
    "click",
    close,
  );
  closeBtn.addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => dialog.remove());

  bring.addEventListener("click", () => {
    try {
      kernel.fs.write(target, revision.text, { createParents: true });
    } catch (error) {
      kernel.notify(t("Could not restore: {error}", { error: (error as Error).message }), "error");
      return;
    }
    kernel.notify(t("Recovered {path}", { path: target }), "success");
    close();
    kernel.launch("notes", { path: target });
  });

  document.body.append(dialog);
  openModal(dialog);
  bring.focus();
}

/**
 * Registers the recall provider. The command bar searches it like any other
 * provider; it contributes only when the live workspace has nothing to say.
 */
export function attachRecall(kernel: Kernel): () => void {
  const past = new PastIndex(kernel);
  const offs = [
    kernel.bus.on("history:change", () => past.invalidate()),
    kernel.bus.on("fs:change", () => past.invalidate()),
  ];

  const off = kernel.intents.registerProvider({
    id: "past",
    search: (query): IntentResult[] => {
      const needle = query.trim();
      if (needle.length < MIN_QUERY) return [];
      // The present wins: a memory that answers over the live file is noise.
      if (kernel.index.search(needle, 1).length > 0) return [];
      const hits = past.search(needle);
      return hits.map((revision) => {
        const command: IntentCommand = {
          id: `past:${revision.index}:${revision.path}`,
          title: revision.path,
          detail: t("In the past · {when} · {state}", {
            when: fmtDay(revision.at, document.documentElement.lang || "en"),
            state: kernel.fs.exists(revision.path)
              ? t("earlier version")
              : t("deleted since"),
          }),
          group: "Files",
          glyph: "clock",
          keywords: ["past", "deleted", "recover", "remember", "version"],
          run: () => openRecovered(kernel, revision, needle),
        };
        return { command, score: 500, indices: [] };
      });
    },
  });

  return () => {
    for (const un of offs) un();
    off();
  };
}
