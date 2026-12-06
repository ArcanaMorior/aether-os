import type { AppContext, AppModule } from "@/kernel/apps";
import { basename } from "@/kernel/vfs";
import { groupByFile, replaceLine, scanWorkspace, toggleTask, type DigestLine } from "@/kernel/digest";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { debounce } from "@/shared/util";
import { t } from "@/shared/i18n";
import "./digest.css";

/**
 * The digest. One list of every task in the workspace, across every file, ticked
 * where it is read. A tick is a normal VFS write, so a mounted folder receives
 * it on disk without this module knowing what a mount is.
 */
function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  const fs = kernel.fs;

  let pattern = ctx.params.query ?? "TODO";
  let selectedPath: string | null = null;

  const countEl = el("span", { className: "digest-count mono", text: "0" });
  const filesEl = el("span", { className: "digest-files mono", text: "0" });
  const statusEl = el("span", { className: "digest-status mono", text: t("IDLE") });

  const queryInput = el("input", {
    className: "input digest-query mono",
    attrs: {
      type: "search",
      spellcheck: "false",
      autocomplete: "off",
      "aria-label": t("Text to collect"),
      "data-role": "digest-query",
    },
  });
  queryInput.value = pattern;

  const listEl = el("div", { className: "digest-list", attrs: { role: "list" } });

  const root = el("div", { className: "app digest-app" }, [
    el("header", { className: "digest-head" }, [
      el("div", { className: "digest-title" }, [
        el("span", { className: "micro", text: t("Digest") }),
        el("h2", { className: "digest-heading", text: t("Everything to do, in one place") }),
      ]),
      el("div", { className: "digest-tools" }, [
        queryInput,
        el("span", { className: "digest-stat" }, [countEl, el("span", { className: "micro", text: t("lines") })]),
        el("span", { className: "digest-stat" }, [filesEl, el("span", { className: "micro", text: t("files") })]),
        statusEl,
      ]),
    ]),
    el("div", { className: "digest-body" }, [listEl]),
  ]);
  ctx.root.append(root);

  const emitSelection = ctx.pipes.output({
    id: "selection",
    name: "Selected task",
    kind: "path",
    description: "The file whose task was last touched",
  });

  const offPattern = ctx.pipes.input(
    {
      id: "pattern",
      name: "Collect text",
      kind: "text",
      description: "Set what the digest collects, e.g. TODO",
    },
    (envelope) => {
      const value = String(envelope.value ?? "").trim();
      if (!value) return;
      pattern = value.slice(0, 40);
      queryInput.value = pattern;
      render();
    },
  );

  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (label: string, state: "idle" | "ok" | "empty", holdMs = 0): void => {
    if (statusTimer !== undefined) clearTimeout(statusTimer);
    statusEl.textContent = label;
    statusEl.dataset.state = state;
    // A confirmation that the next render erases is not a confirmation.
    if (holdMs > 0) {
      statusTimer = setTimeout(() => {
        statusTimer = undefined;
        statusEl.textContent = t("LIVE");
        statusEl.dataset.state = "idle";
      }, holdMs);
    }
  };

  const tick = (line: DigestLine): void => {
    if (!line.tickable) return;
    let content: string;
    try {
      content = fs.read(line.path);
    } catch {
      ctx.notify(t("That file is gone."), "warn");
      render();
      return;
    }
    const currentLine = content.split("\n")[line.index] ?? "";
    const next = toggleTask(currentLine);
    if (next === null) {
      ctx.notify(t("That line has no checkbox to toggle."), "warn");
      return;
    }
    const updated = replaceLine(content, line.index, next);
    if (updated === null) return;
    // A plain VFS write: the mount, the timeline and any open module see it.
    fs.write(line.path, updated);
    selectedPath = line.path;
    emitSelection(line.path);
    setStatus(t("TICKED"), "ok", 1400);
  };

  const openPath = (path: string): void => {
    const node = fs.stat(path);
    if (!node) return;
    if (node.kind === "dir") kernel.launch("files", { path });
    else if (/\.(md|markdown|txt)$/i.test(path)) kernel.launch("notes", { path });
    else kernel.launch("files", { path });
  };

  const render = (): void => {
    clear(listEl);
    const lines = scanWorkspace(fs, { pattern, skip: [] });
    const groups = groupByFile(lines);
    setText(countEl, String(lines.length));
    setText(filesEl, String(groups.length));
    setText(ctx.root.querySelector(".digest-count") ?? countEl, String(lines.length));

    if (lines.length === 0) {
      setStatus(t("NOTHING"), "empty");
      listEl.append(
        el("div", { className: "digest-empty" }, [
          el("span", { className: "digest-empty-glyph", html: icon("check", 22) }),
          el("strong", { text: t("Nothing matched “{pattern}”.", { pattern }) }),
          el("span", { text: t("Change the query, or write a task with “- [ ]” in any note.") }),
        ]),
      );
      updateWidgets(lines);
      return;
    }

    if (statusTimer === undefined) setStatus(t("LIVE"), "idle");
    for (const group of groups) {
      const head = el("div", { className: "digest-group" }, [
        el("button", {
          className: "digest-group-path mono truncate",
          attrs: { type: "button", "data-role": "digest-open", "data-path": group.path },
          text: group.path,
        }),
        el("span", { className: "digest-group-count mono", text: String(group.lines.length) }),
      ]);
      head.querySelector("button")?.addEventListener("click", () => openPath(group.path));
      listEl.append(head);

      for (const line of group.lines) {
        if (!line.tickable) {
          listEl.append(
            el("div", { className: "digest-row", dataset: { tickable: "false" } }, [
              el("span", { className: "digest-dot", attrs: { "aria-hidden": "true" } }),
              el("span", { className: "digest-text mono truncate", text: line.text, attrs: { title: line.text } }),
              el("span", { className: "digest-line mono", text: `:${line.index + 1}` }),
            ]),
          );
          continue;
        }
        const box = el("button", {
          className: "digest-box",
          attrs: {
            type: "button",
            role: "checkbox",
            "aria-checked": String(line.done),
            "aria-label": t("Toggle {text}", { text: line.text.slice(0, 48) }),
            "data-role": "digest-toggle",
          },
        });
        box.append(el("span", { className: "digest-glyph", html: icon("check", 12) }));
        box.addEventListener("click", () => tick(line));
        listEl.append(
          el("div", { className: "digest-row", dataset: { tickable: "true", done: String(line.done) } }, [
            box,
            el("span", { className: "digest-text mono truncate", text: line.text, attrs: { title: line.text } }),
            el("span", { className: "digest-line mono", text: `:${line.index + 1}` }),
          ]),
        );
        void basename;
      }
    }
    updateWidgets(lines);
  };

  const updateWidgets = (lines: DigestLine[]): void => {
    const done = lines.filter((line) => line.done).length;
    const tickable = lines.filter((line) => line.tickable).length;
    ctx.setWidgets([
      { id: "open", label: t("Open"), value: String(tickable - done), tone: "accent" },
      { id: "done", label: t("Done"), value: String(done) },
      { id: "files", label: t("Files"), value: String(new Set(lines.map((line) => line.path)).size) },
      { id: "query", label: t("Query"), value: pattern || "—" },
    ]);
  };

  const renderSoon = debounce(render, 220);

  queryInput.addEventListener("input", () => {
    pattern = queryInput.value.slice(0, 40);
    renderSoon();
  });

  const offFs = kernel.bus.on("fs:change", () => renderSoon());
  const offParams = ctx.onParams((params) => {
    if (params.query !== undefined) {
      pattern = params.query;
      queryInput.value = params.query;
      render();
    }
  });

  const stopCommand = ctx.commands.register({
    id: "refresh",
    title: t("Digest: scan the workspace again"),
    detail: t("Re-reads every file for the current query"),
    keywords: ["digest", "todo", "tasks", "scan", "refresh"],
    glyph: "layers",
    run: () => {
      render();
      ctx.notify(t("Digest rescanned: {count} line(s).", { count: scanWorkspace(fs, { pattern }).length }), "info");
    },
  });

  const stopCommand2 = ctx.commands.register({
    id: "query",
    title: t("Digest: collect text"),
    prefix: "digest",
    detail: t("digest <text> sets what the list collects"),
    keywords: ["digest", "query", "filter", "collect"],
    glyph: "search",
    run: (arg) => {
      const value = arg.trim();
      if (!value) {
        render();
        return;
      }
      pattern = value.slice(0, 40);
      queryInput.value = pattern;
      render();
    },
  });

  render();

  return () => {
    offFs();
    offParams();
    offPattern();
    stopCommand();
    stopCommand2();
    if (statusTimer !== undefined) clearTimeout(statusTimer);
    renderSoon.cancel();
    void selectedPath;
  };
}

export const module: AppModule = { mount };
