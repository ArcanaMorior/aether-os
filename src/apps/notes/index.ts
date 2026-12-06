import type { AppContext, AppModule } from "@/kernel/apps";
import type { Widget } from "@/shared/types";
import { clear, el, setIcon, setIconLabel, setMarkup, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { textareaCaretRect } from "@/design/selection";
import { countWords, renderMarkdown } from "@/shared/markdown";
import {
  debounce,
  fileTitle,
  formatRelative,
  sanitizeFileName,
} from "@/shared/util";
import { basename, dirname, normalizePath } from "@/kernel/vfs";
import "./notes.css";
import { t } from "@/shared/i18n";

const DIR = "/notes";

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  if (!kernel.fs.exists(DIR)) kernel.fs.mkdir(DIR, { recursive: true });

  let selectedPath = "";
  let dirty = false;
  let preview = false;
  let savedAt = 0;
  let lastPipedText = "";

  const listEl = el("div", {
    className: "notes-items",
    attrs: { role: "group", "aria-label": t("Notes") },
  });
  const countEl = el("span", { className: "notes-count mono", text: "0" });
  const titleInput = el("input", {
    className: "notes-title",
    attrs: {
      "aria-label": t("Note title"),
      spellcheck: "false",
      autocomplete: "off",
    },
  });
  const pathEl = el("span", { className: "notes-path mono truncate" });
  const savedEl = el("span", { className: "notes-saved mono" });
  const textarea = el("textarea", {
    className: "notes-textarea",
    attrs: {
      "aria-label": t("Note content"),
      spellcheck: "true",
      placeholder: t("Begin writing. Markdown is welcome."),
    },
  });
  const previewEl = el("article", { className: "notes-preview", attrs: { "aria-live": "off" } });
  previewEl.hidden = true;
  const bodyEl = el("div", { className: "notes-body" }, [textarea, previewEl]);
  const wordsEl = el("span", { className: "mono" });
  const charsEl = el("span", { className: "mono" });
  const readingEl = el("span", { className: "mono" });
  const footerEl = el("footer", { className: "notes-footer" }, [
    wordsEl,
    el("span", { className: "notes-dot", text: "·" }),
    charsEl,
    el("span", { className: "notes-dot", text: "·" }),
    readingEl,
  ]);
  const previewBtn = el("button", {
    className: "btn btn--sm",
    html: `${icon("eye", 14)}<span>${t("Preview")}</span>`,
    attrs: { type: "button", "aria-pressed": "false", title: t("Toggle preview (Ctrl/Cmd + Enter)") },
  });
  const saveBtn = el("button", {
    className: "icon-btn",
    html: icon("save", 16),
    attrs: { type: "button", title: t("Save now (Ctrl/Cmd + S)"), "aria-label": t("Save note") },
  });
  const haloBtn = el("button", {
    className: "icon-btn",
    html: icon("copy", 15),
    attrs: {
      type: "button",
      title: t("Actions for the selected text"),
      "aria-label": t("Show actions for selected text"),
    },
  });
  const newBtn = el("button", {
    className: "icon-btn notes-new",
    html: icon("plus", 16),
    attrs: { type: "button", title: t("New note"), "aria-label": t("Create a new note") },
  });

  const root = el("div", { className: "app notes-app" }, [
    el("aside", { className: "notes-side" }, [
      el("div", { className: "notes-side-head" }, [
        el("span", { className: "micro", text: t("Notes") }),
        countEl,
        el("span", { className: "spacer" }),
        newBtn,
      ]),
      listEl,
      el("div", { className: "notes-side-foot" }, [
        el("span", { className: "micro", text: t("Vault") }),
        el("span", { className: "mono faint", text: DIR }),
      ]),
    ]),
    el("section", { className: "notes-main" }, [
      el("header", { className: "notes-head" }, [
        el("div", { className: "notes-heading" }, [
          titleInput,
          el("div", { className: "notes-sub" }, [pathEl, savedEl]),
        ]),
        previewBtn,
        haloBtn,
        saveBtn,
      ]),
      bodyEl,
      footerEl,
    ]),
  ]);
  ctx.root.append(root);

  /** Writes the editor back to the VFS. Returns false when there is nowhere to write. */
  const save = (): boolean => {
    if (!selectedPath) return false;
    try {
      kernel.fs.write(selectedPath, textarea.value);
      dirty = false;
      savedAt = Date.now();
      updateSavedLabel();
      renderList();
      updateStats();
      return true;
    } catch (error) {
      console.error(error);
      ctx.notify(t("Could not save: {error}", { error: (error as Error).message }), "error");
      return false;
    }
  };

  /** The explicit Save action: same write, but the user asked for the receipt. */
  const saveAndAnnounce = (): boolean => {
    const saved = save();
    if (saved && selectedPath) {
      ctx.notify(t("Saved {name}", { name: basename(selectedPath) }), "success");
    }
    return saved;
  };

  const saveSoon = debounce(() => save(), 450);

  const emitNote = ctx.pipes.output({
    id: "note",
    name: "Note content",
    kind: "text",
    description: "The full text of the open note",
  });
  const emitSelection = ctx.pipes.output({
    id: "selection",
    name: "Selection",
    kind: "text",
    description: "Text selected in the editor or preview",
  });
  const publishNote = debounce((value: string) => emitNote(value), 120);
  const publishSelection = debounce((value: string) => emitSelection(value), 140);

  const offPipeIn = ctx.pipes.input(
    {
      id: "insert",
      name: "Insert text",
      kind: "text",
      description: "Append incoming text to the open note",
    },
    (envelope) => {
      if (!selectedPath) return;
      const text = typeof envelope.value === "string" ? envelope.value : envelope.preview;
      if (!text || text === lastPipedText) return;
      lastPipedText = text;
      const prefix = textarea.value.length > 0 && !textarea.value.endsWith("\n") ? "\n\n" : "";
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.setRangeText(`${prefix}${text}`, start, end, "end");
      dirty = true;
      updateSavedLabel();
      updateStats();
      publishNote(textarea.value);
      saveSoon();
      ctx.notify(
        t("Piped from {app} · {port}", { app: envelope.fromApp, port: envelope.fromPort }),
        "info",
      );
    },
  );

  const updateSavedLabel = (): void => {
    if (!savedAt) {
      setText(savedEl, "unsaved");
      return;
    }
    setText(savedEl, t("saved {time}", { time: formatRelative(savedAt) }));
  };

  const pushWidgets = debounce(() => {
    if (!selectedPath) {
      ctx.setWidgets([]);
      return;
    }
    const words = countWords(textarea.value);
    const ownLinks = kernel.pipes
      .getState()
      .links.filter((link) => link.from.startsWith("notes::") || link.to.startsWith("notes::")).length;
    const widgets: Widget[] = [
      { id: "words", label: t("Words"), value: String(words) },
      { id: "chars", label: t("Characters"), value: String(textarea.value.length) },
      {
        id: "state",
        label: t("State"),
        value: dirty ? "Modified" : "Saved",
        tone: dirty ? "warn" : "accent",
        hint: basename(selectedPath),
      },
      {
        id: "pipes",
        label: t("Pipes"),
        value: String(ownLinks),
        hint: ownLinks > 0 ? "live routing" : "Alt+P to connect",
      },
    ];
    ctx.setWidgets(widgets);
  }, 200);

  const updateStats = (): void => {
    const words = countWords(textarea.value);
    setText(wordsEl, t("{count} words", { count: words }));
    setText(charsEl, t("{count} chars", { count: textarea.value.length }));
    const minutes = Math.max(1, Math.ceil(words / 220));
    setText(readingEl, t("{count} min read", { count: minutes }));
    pushWidgets();
  };

  const listNotes = (): Array<{ path: string; title: string; excerpt: string; updatedAt: number }> => {
    return kernel.fs
      .list(DIR)
      .filter((node) => node.kind === "file" && /\.(md|txt)$/i.test(node.name))
      .map((node) => {
        const path = normalizePath(`${DIR}/${node.name}`);
        const content = node.kind === "file" ? node.content : "";
        const excerpt =
          content
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !/^#{1,6}\s/.test(line))
            .map((line) => line.replace(/^[-*+>]\s*/, ""))
            .find((line) => line.length > 0) ?? "Empty note";
        return {
          path,
          title: fileTitle(node.name),
          excerpt: excerpt.slice(0, 90),
          updatedAt: node.updatedAt,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  };

  const deleteButtons = new Map<string, HTMLButtonElement>();
  let armedPath: string | null = null;
  let armTimer: ReturnType<typeof setTimeout> | undefined;

  // pi-lens-ignore: no-flag-argument -- the argument selects the painted state, not a branch of behaviour
  const paintDelete = (button: HTMLButtonElement, title: string, armed: boolean): void => {
    button.dataset.armed = String(armed);
    button.classList.toggle("note-delete--armed", armed);
    setIcon(button, icon(armed ? "alert" : "trash", 14));
    button.title = armed
      ? t("Click again to delete {title}", { title })
      : t("Delete {title}", { title });
    button.setAttribute(
      "aria-label",
      armed
        ? t("Confirm delete note {title}", { title })
        : t("Delete note {title}", { title }),
    );
  };

  const disarmDelete = (): void => {
    if (armTimer !== undefined) clearTimeout(armTimer);
    armTimer = undefined;
    const path = armedPath;
    armedPath = null;
    if (!path) return;
    const button = deleteButtons.get(path);
    if (button) paintDelete(button, button.dataset.title ?? "", false);
  };

  const deleteNote = (path: string): void => {
    const normalized = normalizePath(path);
    if (!kernel.fs.stat(normalized)) return;
    const title = fileTitle(basename(normalized));
    if (normalized === selectedPath) {
      // A pending autosave would recreate the file right after the delete.
      saveSoon.cancel();
      dirty = false;
    }
    try {
      kernel.fs.remove(normalized);
    } catch (error) {
      ctx.notify(
        t("Could not delete {title}: {error}", { title, error: (error as Error).message }),
        "error",
      );
      return;
    }
    ctx.notify(t("Deleted {title}", { title }), "success");
    listEl
      .querySelector<HTMLButtonElement>(".note-item")
      ?.focus({ preventScroll: true });
  };

  const requestDelete = (path: string): void => {
    const normalized = normalizePath(path);
    if (armedPath === normalized) {
      disarmDelete();
      deleteNote(normalized);
      return;
    }
    disarmDelete();
    armedPath = normalized;
    const button = deleteButtons.get(normalized);
    const title = button?.dataset.title ?? fileTitle(basename(normalized));
    if (button) paintDelete(button, title, true);
    ctx.notify(t("Click again to delete “{title}”.", { title }), "warn");
    armTimer = setTimeout(disarmDelete, 3200);
  };

      const renderList = (): void => {
    const notes = listNotes();
    setText(countEl, String(notes.length));
    clear(listEl);
    deleteButtons.clear();
    if (armedPath && !notes.some((note) => note.path === armedPath)) {
      if (armTimer !== undefined) clearTimeout(armTimer);
      armTimer = undefined;
      armedPath = null;
    }
        if (notes.length === 0) {
      listEl.append(
        el("div", { className: "notes-empty" }, [
          el("p", { className: "muted", text: t("No notes yet.") }),
          el("p", { className: "faint", text: t("Press + or type “new note”.") }),
        ]),
      );
      return;
    }
    for (const note of notes) {
      const active = note.path === selectedPath;
      const button = el("button", {
        className: "note-item",
        attrs: { type: "button" },
        dataset: { active: String(active), path: note.path },
      }, [
        el("span", { className: "note-item-title truncate", text: note.title }),
        el("span", { className: "note-item-excerpt truncate", text: note.excerpt }),
        el("span", { className: "note-item-meta mono", text: formatRelative(note.updatedAt) }),
      ]);
      button.addEventListener("click", () => {
        disarmDelete();
        if (note.path === selectedPath) return;
        if (dirty) save();
        openNote(note.path);
      });
      const deleteBtn = el("button", {
        className: "icon-btn note-delete",
        html: icon("trash", 14),
        attrs: { type: "button" },
        dataset: { path: note.path, title: note.title },
      });
      paintDelete(deleteBtn, note.title, armedPath === note.path);
      deleteBtn.addEventListener("click", () => requestDelete(note.path));
      deleteButtons.set(note.path, deleteBtn);
      listEl.append(
        el("div", {
          className: "note-row",
          dataset: { path: note.path, active: String(active) },
        }, [button, deleteBtn]),
      );
    }
  };

  const setEditor = (content: string): void => {
    textarea.value = content;
    dirty = false;
    clear(previewEl);
    if (preview) renderPreview();
    updateStats();
    publishNote(content);
  };

  const renderPreview = (): void => {
    setMarkup(previewEl, renderMarkdown(textarea.value));
  };

  const openNote = (path: string): void => {
    const normalized = normalizePath(path);
    if (normalized !== selectedPath) disarmDelete();
    try {
      const content = kernel.fs.read(normalized);
      selectedPath = normalized;
      setEditor(content);
      titleInput.value = fileTitle(basename(normalized));
      setText(pathEl, normalized);
      savedAt = kernel.fs.stat(normalized)?.updatedAt ?? 0;
      updateSavedLabel();
      textarea.scrollTop = 0;
      renderList();
      updateStats();
    } catch (error) {
      ctx.notify(
        t("Cannot open {path}: {error}", { path: normalized, error: (error as Error).message }),
        "error",
      );
    }
  };

  const uniquePath = (name: string): string => {
    const safe = sanitizeFileName(name);
    let candidate = `${DIR}/${safe}.md`;
    let index = 2;
    while (kernel.fs.exists(candidate)) {
      candidate = `${DIR}/${safe} ${index}.md`;
      index += 1;
    }
    return candidate;
  };

  const createNote = (title = ""): void => {
    if (dirty) save();
    const path = uniquePath(title || "Untitled");
    const name = fileTitle(basename(path));
    try {
      kernel.fs.write(path, `# ${name}\n\n`);
      openNote(path);
      titleInput.focus();
      titleInput.select();
      ctx.notify(t("Created {name}", { name: basename(path) }), "success");
    } catch (error) {
      ctx.notify(t("Could not create note: {error}", { error: (error as Error).message }), "error");
    }
  };

  const rename = (): void => {
    if (!selectedPath) return;
    const clean = sanitizeFileName(titleInput.value);
    const extension = selectedPath.endsWith(".txt") ? ".txt" : ".md";
    const nextPath = `${dirname(selectedPath)}/${clean}${extension}`;
    if (normalizePath(nextPath) === selectedPath) {
      titleInput.value = fileTitle(basename(selectedPath));
      return;
    }
    if (kernel.fs.exists(nextPath)) {
      ctx.notify(t("A file named “{name}” already exists.", { name: `${clean}${extension}` }), "warn");
      titleInput.value = fileTitle(basename(selectedPath));
      return;
    }
    try {
      if (dirty) save();
      kernel.fs.move(selectedPath, nextPath);
      selectedPath = normalizePath(nextPath);
      setText(pathEl, selectedPath);
      renderList();
      ctx.notify(t("Renamed to {name}", { name: `${clean}${extension}` }), "success");
    } catch (error) {
      ctx.notify(t("Rename failed: {error}", { error: (error as Error).message }), "error");
      titleInput.value = fileTitle(basename(selectedPath));
    }
  };

  const togglePreview = (): void => {
    preview = !preview;
    if (preview) {
      renderPreview();
      previewEl.hidden = false;
      textarea.hidden = true;
    } else {
      previewEl.hidden = true;
      textarea.hidden = false;
      textarea.focus();
    }
    previewBtn.setAttribute("aria-pressed", String(preview));
    setIconLabel(previewBtn, icon(preview ? "edit" : "eye", 14), preview ? t("Write") : t("Preview"));
  };

  textarea.addEventListener("input", () => {
    dirty = true;
    updateSavedLabel();
    updateStats();
    publishNote(textarea.value);
    saveSoon();
  });

  const showSelectionHalo = (announce: boolean): void => {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value.slice(start, end).trim();
    if (!text) {
      if (announce) ctx.notify(t("Select some text first."), "info");
      return;
    }
    publishSelection(text);
    const caret = textareaCaretRect(textarea, end);
    ctx.halo.show({
      text,
      kind: "text",
      anchor: caret,
    });
  };
  const scheduleSelectionHalo = debounce(() => showSelectionHalo(false), 260);
  textarea.addEventListener("select", scheduleSelectionHalo);
  haloBtn.addEventListener("click", () => showSelectionHalo(true));

  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      titleInput.blur();
    }
    if (event.key === "Escape") {
      titleInput.value = fileTitle(basename(selectedPath));
      titleInput.blur();
    }
  });
  titleInput.addEventListener("blur", rename);

  saveBtn.addEventListener("click", () => saveAndAnnounce());
  newBtn.addEventListener("click", () => createNote());
  previewBtn.addEventListener("click", togglePreview);

  const stopDeleteCommand = ctx.commands.register({
    id: "delete-note",
    title: t("Notes: delete current note"),
    detail: t("Asks for a second confirmation before removing the file"),
    keywords: ["notes", "delete", "remove", "trash"],
    glyph: "trash",
    run: () => {
      if (!selectedPath) {
        ctx.notify(t("No note is open."), "warn");
        return;
      }
      requestDelete(selectedPath);
    },
  });

  listEl.addEventListener("keydown", (event) => {
    if (event.key !== "Delete" || event.metaKey || event.ctrlKey || event.altKey) return;
    const row = (event.target as HTMLElement | null)?.closest<HTMLElement>(".note-row");
    const path = row?.dataset.path;
    if (!path) return;
    event.preventDefault();
    requestDelete(path);
  });

  const onKeydown = (event: KeyboardEvent): void => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveSoon.cancel();
      saveAndAnnounce();
    }
    if (mod && event.key === "Enter") {
      event.preventDefault();
      togglePreview();
    }
  };
  root.addEventListener("keydown", onKeydown);

  const offFs = kernel.bus.on("fs:change", (change) => {
    if (change.path === selectedPath && change.type === "delete") {
      selectedPath = "";
      textarea.value = "";
      titleInput.value = "";
      clear(previewEl);
      dirty = false;
      updateStats();
      ctx.setTitle(t("Notes"));
      const next = listNotes()[0];
      if (next) {
        openNote(next.path);
      } else {
        setText(pathEl, "");
        setText(savedEl, "");
        renderList();
      }
      return;
    }
    if (change.path === selectedPath && change.type === "update" && !dirty) {
      try {
        const content = kernel.fs.read(selectedPath);
        if (content !== textarea.value) {
          const scroll = textarea.scrollTop;
          setEditor(content);
          textarea.scrollTop = scroll;
        }
      } catch {
        // The file may have moved; the next focus or event will settle it.
      }
    }
    if (change.path.startsWith(`${DIR}/`) || change.path === DIR) renderList();
  });

  const offPipeChange = kernel.bus.on("pipe:change", () => pushWidgets());
  const offHistory = kernel.bus.on("history:restore", () => {
    dirty = false;
    const target = selectedPath && kernel.fs.exists(selectedPath) ? selectedPath : listNotes()[0]?.path;
    if (target) {
      openNote(target);
    } else {
      selectedPath = "";
      textarea.value = "";
      titleInput.value = "";
      clear(previewEl);
      renderList();
      updateStats();
    }
    pushWidgets();
  });

  const offParams = ctx.onParams((params) => {
    if (params.new === "1") {
      createNote(params.title ?? "");
      return;
    }
    if (params.path) openNote(params.path);
  });

  if (ctx.params.new === "1") createNote(ctx.params.title ?? "");
  else if (ctx.params.path) openNote(ctx.params.path);
  else {
    const first = listNotes()[0];
    if (first) openNote(first.path);
    else {
      renderList();
      createNote("Welcome");
    }
  }

  updateStats();
  renderList();

  return () => {
    saveSoon.flush();
    saveSoon.cancel();
    disarmDelete();
    stopDeleteCommand();
    publishNote.cancel();
    publishSelection.cancel();
    scheduleSelectionHalo.cancel();
    offPipeIn();
    offPipeChange();
    offHistory();
    offFs();
    offParams();
    root.removeEventListener("keydown", onKeydown);
  };
}

export const module: AppModule = { mount };
