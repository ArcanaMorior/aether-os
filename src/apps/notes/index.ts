import type { AppContext, AppModule } from "@/kernel/apps";
import type { Widget } from "@/shared/types";
import { clear, el, setIcon, setIconLabel, setMarkup, setText } from "@/design/dom";
import { MAX_HIGHLIGHT_CHARS, highlightMarkdown } from "@/shared/highlight";
import { merge3 } from "@/kernel/merge";
import { isWindowed, needsRecenter, spliceWindow, toWindowOffset, windowFor } from "@/shared/window";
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
import { readCaret, rememberCaret } from "@/shared/caret";
import { impactOf } from "@/kernel/impact";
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
  // The overlay draws the coloured text; the textarea keeps the caret, the
  // selection, native undo and the accessibility tree.
  const highlightEl = el("pre", {
    className: "notes-highlight",
    attrs: { "aria-hidden": "true", "data-role": "notes-highlight" },
  });
  const bigFileEl = el("span", {
    className: "notes-bigfile mono",
    text: t("large file · highlighting off"),
    attrs: { "data-role": "notes-bigfile" },
  });
  bigFileEl.hidden = true;
  const previewEl = el("article", { className: "notes-preview", attrs: { "aria-live": "off" } });
  previewEl.hidden = true;
  const editorEl = el("div", { className: "notes-editor" }, [highlightEl, textarea]);
  const remoteBar = el("div", { className: "notes-remote", attrs: { hidden: true, "data-role": "notes-remote" } });
  const remoteText = el("span", { className: "notes-remote-text", text: "" });
  const loadTheirs = el("button", {
    className: "btn btn--sm",
    text: t("Load theirs"),
    attrs: { type: "button", "data-role": "notes-load-remote" },
  });
  const keepMine = el("button", {
    className: "btn btn--sm",
    text: t("Keep mine"),
    attrs: { type: "button", "data-role": "notes-keep-mine" },
  });
  remoteBar.append(remoteText, loadTheirs, keepMine);
  editorEl.append(remoteBar);

  const hideRemote = (): void => {
    remoteBar.hidden = true;
    remoteText.textContent = "";
  };

  loadTheirs.addEventListener("click", () => {
    if (!selectedPath) return;
    const remote = kernel.fs.exists(selectedPath) ? kernel.fs.read(selectedPath) : "";
    loadDocument(remote);
    lastSynced = remote;
    dirty = false;
    hideRemote();
    updateSavedLabel();
    updateStats();
    scheduleHighlight();
    windowLabel();
    ctx.notify(t("Their version is loaded. Your local edits are gone."), "info");
  });
  keepMine.addEventListener("click", () => {
    hideRemote();
    save();
  });
  const bodyEl = el("div", { className: "notes-body" }, [editorEl, previewEl]);
  const wordsEl = el("span", { className: "mono" });
  const charsEl = el("span", { className: "mono" });
  const readingEl = el("span", { className: "mono" });
  const footerEl = el("footer", { className: "notes-footer" }, [
    bigFileEl,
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
      kernel.fs.write(selectedPath, content());
      lastSynced = content();
      dirty = false;
      savedAt = Date.now();
      // The editor is the only place that knows where the caret is; a save is
      // the natural moment to admit it, so a resume can put you back there.
      rememberCaret(
        selectedPath,
        windowed ? view.start + textarea.selectionStart : textarea.selectionStart,
      );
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

  /**
   * Autosave with a delay that suits the document: a small note saves quickly, a
   * two-megabyte one waits, because a whole-file write per keystroke is exactly
   * what makes a big note feel broken.
   */
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const cancelSave = (): void => {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = undefined;
  };
  const saveSoon = (): void => {
    cancelSave();
    const delay = contentLength > MAX_HIGHLIGHT_CHARS ? 1_200 : 450;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      save();
    }, delay);
  };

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
  let publishTimer: ReturnType<typeof setTimeout> | undefined;
  const publishNote = (value: string): void => {
    if (publishTimer !== undefined) clearTimeout(publishTimer);
    // A 2 MB string through the bus on every pause is a second freeze
    // pretending to be a feature; large notes publish slowly.
    const delay = value.length > MAX_HIGHLIGHT_CHARS ? 900 : 120;
    publishTimer = setTimeout(() => {
      publishTimer = undefined;
      emitNote(value);
    }, delay);
  };
  publishNote.cancel = (): void => {
    if (publishTimer !== undefined) clearTimeout(publishTimer);
    publishTimer = undefined;
  };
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
      const current = content();
      const prefix = current.length > 0 && !current.endsWith("\n") ? "\n\n" : "";
      const start = windowed ? view.start + textarea.selectionStart : textarea.selectionStart;
      const end = windowed ? view.start + textarea.selectionEnd : textarea.selectionEnd;
      const next = `${current.slice(0, start)}${prefix}${text}${current.slice(end)}`;
      loadDocument(next);
      textarea.focus();
      textarea.setSelectionRange(windowed ? toWindowOffset(view, start + prefix.length + text.length) : start + prefix.length + text.length, windowed ? toWindowOffset(view, start + prefix.length + text.length) : start + prefix.length + text.length);
      dirty = true;
      updateSavedLabel();
      updateStats();
      publishNote(content());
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
    // Same rule as the footer: never scan a huge document on a keystroke path.
    const words = isHuge() ? lastWords : countWords(content());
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

  const updateStatsSoon = debounce(() => updateStats(), 250);
  let lastWords = 0;
  let lastChars = 1;
  /** Length of the document, tracked so hot paths never re-read it. */
  let contentLength = 0;
  /** The content this editor last agreed on with the file — the merge base. */
  let lastSynced = "";
  /**
   * Above the windowing threshold the textarea stops holding the document and
   * holds a slice of it; edits are spliced back by offset.
   */
  let doc = "";
  let windowed = false;
  let view = { start: 0, end: 0 };

  /** The document as the rest of the app sees it. */
  const content = (): string => (windowed ? doc : textarea.value);

  const loadDocument = (text: string): void => {
    doc = text;
    contentLength = text.length;
    windowed = isWindowed(text.length, MAX_HIGHLIGHT_CHARS);
    view = windowed ? windowFor(text.length, 0) : { start: 0, end: text.length };
    textarea.value = windowed ? doc.slice(view.start, view.end) : doc;
    textarea.classList.toggle("notes-textarea--plain", windowed);
    bigFileEl.hidden = !windowed;
  };

  const windowLabel = (): void => {
    if (!windowed) return;
    bigFileEl.textContent = t("large file · window {start}–{end} of {total}", {
      start: String(view.start),
      end: String(view.end),
      total: String(contentLength),
    });
  };

  const isHuge = (): boolean => contentLength > MAX_HIGHLIGHT_CHARS;

  const updateStats = (): void => {
    const chars = contentLength || content().length;
    // Counting words scans the whole document. On a large file it is the one
    // thing that makes typing stutter, so above the highlighting cap the count
    // is approximated from the last known density instead.
    const words = isHuge() ? Math.round((lastWords / Math.max(1, lastChars)) * chars) : countWords(textarea.value);
    lastWords = words;
    lastChars = chars;
    setText(wordsEl, t("{count} words", { count: words }));
    setText(charsEl, t("{count} chars", { count: chars }));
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
      cancelSave();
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
    // Consequences before: arming is the moment to say what the delete breaks.
    const impact = impactOf(normalized, {
      index: kernel.index,
      rules: kernel.rules,
      lenses: kernel.lenses,
      recipes: kernel.recipes,
    });
    ctx.notify(
      impact.total > 0
        ? t("{count} things depend on “{title}”. Click again to delete.", {
            count: impact.total,
            title,
          })
        : t("Click again to delete “{title}”.", { title }),
      "warn",
    );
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

  const setEditor = (text: string): void => {
    loadDocument(text);
    lastSynced = text;
    dirty = false;
    clear(previewEl);
    if (preview) renderPreview();
    updateStats();
    scheduleHighlight();
    windowLabel();
    publishNote(content());
  };

  const renderPreview = (): void => {
    const text = content();
    if (text.length > MAX_HIGHLIGHT_CHARS) {
      clear(previewEl);
      previewEl.append(
        el("p", {
          className: "notes-preview-note faint",
          text: t("Preview is limited to the first {chars} characters of a large note.", {
            chars: String(MAX_HIGHLIGHT_CHARS),
          }),
        }),
      );
      setMarkup(previewEl, renderMarkdown(text.slice(0, MAX_HIGHLIGHT_CHARS)));
      return;
    }
    setMarkup(previewEl, renderMarkdown(text));
  };

  /** Params are the open note; only touch them when they actually change. */
  const publishPath = (path: string): void => {
    const record = kernel.processes.get(ctx.appId);
    if (record?.params.path === path) return;
    kernel.processes.updateParams(ctx.appId, { path });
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
      // The open note is process state, not a private variable: the desk (per
      // window) and the session (per workspace) both restore from here, and a
      // second window should be able to open a path into this one.
      publishPath(normalized);
      // Resume: the caret goes back where it was, if this window left one here.
      if (!windowed) {
        const remembered = readCaret(normalized);
        if (remembered !== null && remembered <= content.length) {
          textarea.setSelectionRange(remembered, remembered);
        }
      }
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
      highlightEl.hidden = true;
    } else {
      previewEl.hidden = true;
      textarea.hidden = false;
      highlightEl.hidden = false;
      scheduleHighlight();
      textarea.focus();
    }
    previewBtn.setAttribute("aria-pressed", String(preview));
    setIconLabel(previewBtn, icon(preview ? "edit" : "eye", 14), preview ? t("Write") : t("Preview"));
  };

  /* ——— Highlighting overlay ————————————————————————— */

  let highlighting = true;
  let highlightFrame = 0;

  const syncOverlayScroll = (): void => {
    highlightEl.scrollTop = textarea.scrollTop;
    highlightEl.scrollLeft = textarea.scrollLeft;
  };

  const paintHighlight = (): void => {
    highlightFrame = 0;
    if (!highlighting || preview) return;
    // The textarea may hold only a window: length and windowing are decided by
    // the document, never by what is currently rendered.
    if (windowed) {
      // Escaping two megabytes would cost more than the note is worth: the
      // overlay steps aside and the textarea shows plain text.
      clear(highlightEl);
      highlightEl.hidden = true;
      textarea.classList.add("notes-textarea--plain");
      bigFileEl.hidden = false;
      return;
    }
    highlightEl.hidden = false;
    textarea.classList.remove("notes-textarea--plain");
    bigFileEl.hidden = true;
    const { html, plain } = highlightMarkdown(textarea.value);
    // `setMarkup` runs the same allowlist as every other markup sink; the text
    // was escaped by the highlighter before any tag was added.
    setMarkup(highlightEl, html);
    highlightEl.dataset.plain = String(plain);
    bigFileEl.hidden = !plain;
    textarea.classList.toggle("notes-textarea--plain", plain);
    syncOverlayScroll();
  };

  /**
   * Repaint coalescing: a frame if one comes, a timer if it does not. Browsers
   * throttle `requestAnimationFrame` in a background tab (and under heavy load),
   * and an overlay that waits forever is worse than one that is 100 ms late.
   */
  let highlightTimer: ReturnType<typeof setTimeout> | undefined;
  /** Below this size the overlay is painted synchronously: no frame, no race. */
  const SYNC_HIGHLIGHT_CHARS = 20_000;

  const scheduleHighlight = (): void => {
    if (contentLength <= SYNC_HIGHLIGHT_CHARS) {
      // A small document costs less than a frame to colour: paint it now, so the
      // overlay can never lag behind the text someone is looking at.
      if (highlightFrame !== 0) cancelAnimationFrame(highlightFrame);
      if (highlightTimer !== undefined) clearTimeout(highlightTimer);
      highlightTimer = undefined;
      paintHighlight();
      return;
    }
    if (highlightFrame !== 0) return;
    highlightFrame = requestAnimationFrame(() => {
      if (highlightTimer !== undefined) clearTimeout(highlightTimer);
      highlightTimer = undefined;
      paintHighlight();
    });
    highlightTimer = setTimeout(() => {
      highlightTimer = undefined;
      if (highlightFrame !== 0) cancelAnimationFrame(highlightFrame);
      paintHighlight();
    }, 150);
  };

  textarea.addEventListener("scroll", syncOverlayScroll);

  textarea.addEventListener("input", () => {
    if (windowed) {
      const slice = textarea.value;
      const caretInSlice = textarea.selectionStart;
      const result = spliceWindow(doc, view, slice);
      doc = result.doc;
      contentLength = doc.length;
      view = { start: result.start, end: result.end };
      // Slide only when the caret gets close to an edge: a window that moves on
      // every keystroke makes the text jump under the cursor.
      const caret = view.start + caretInSlice;
      if (needsRecenter(view, caret)) {
        view = windowFor(contentLength, caret);
        const local = toWindowOffset(view, caret);
        textarea.value = doc.slice(view.start, view.end);
        textarea.setSelectionRange(local, local);
      }
      windowLabel();
      dirty = true;
      updateSavedLabel();
      updateStatsSoon();
      publishNote(doc);
      saveSoon();
      return;
    }

    // One read of a two-megabyte value per keystroke, not four: the string is
    // synchronised from the editing buffer on each read, and that is what turns
    // typing into a slideshow.
    const value = textarea.value;
    contentLength = value.length;
    dirty = true;
    updateSavedLabel();
    updateStatsSoon();
    scheduleHighlight();
    publishNote(value);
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

  const findInput = el("input", {
    className: "input notes-find-input",
    attrs: {
      type: "search",
      spellcheck: "false",
      "aria-label": t("Find in note"),
      placeholder: t("Find in note…"),
      "data-role": "notes-find",
    },
  });
  const findCount = el("span", { className: "notes-find-count mono", text: "0/0" });
  const findPrev = el("button", {
    className: "icon-btn",
    html: icon("chevron-left", 13),
    attrs: { type: "button", "aria-label": t("Previous match"), "data-role": "notes-find-prev" },
  });
  const findNext = el("button", {
    className: "icon-btn",
    html: icon("chevron-right", 13),
    attrs: { type: "button", "aria-label": t("Next match"), "data-role": "notes-find-next" },
  });
  const findBar = el("div", { className: "notes-find", attrs: { hidden: true, "data-role": "notes-find-bar" } }, [
    findInput,
    findCount,
    findPrev,
    findNext,
  ]);
  editorEl.append(findBar);

  let findHits: number[] = [];
  let findIndex = -1;

  const runFind = (from: number): void => {
    const needle = findInput.value;
    findHits = [];
    findIndex = -1;
    if (needle.length === 0) {
      setText(findCount, "0/0");
      return;
    }
    const haystack = content().toLowerCase();
    const wanted = needle.toLowerCase();
    let at = haystack.indexOf(wanted);
    while (at !== -1 && findHits.length < 2000) {
      findHits.push(at);
      at = haystack.indexOf(wanted, at + wanted.length);
    }
    setText(findCount, `${findHits.length === 0 ? 0 : 1}/${findHits.length}`);
    if (findHits.length > 0) jumpTo(Math.max(0, findHits.findIndex((hit) => hit >= from)));
  };

  const jumpTo = (index: number): void => {
    const hit = findHits[index];
    if (hit === undefined) return;
    findIndex = index;
    if (windowed) {
      // A match outside the window means the window has to move to it.
      view = windowFor(contentLength, hit);
      textarea.value = doc.slice(view.start, view.end);
      windowLabel();
    }
    const local = windowed ? toWindowOffset(view, hit) : hit;
    textarea.focus();
    textarea.setSelectionRange(local, local + findInput.value.length);
    setText(findCount, `${index + 1}/${findHits.length}`);
    const total = windowed ? Math.max(1, view.end - view.start) : Math.max(1, content().length);
    const ratio = local / total;
    textarea.scrollTop = Math.max(0, ratio * textarea.scrollHeight - textarea.clientHeight / 2);
    syncOverlayScroll();
  };

  findInput.addEventListener("input", () =>
    runFind(windowed ? view.start + textarea.selectionStart : textarea.selectionStart),
  );
  findPrev.addEventListener("click", () => {
    if (findHits.length === 0) return;
    jumpTo((findIndex - 1 + findHits.length) % findHits.length);
  });
  findNext.addEventListener("click", () => {
    if (findHits.length === 0) return;
    jumpTo((findIndex + 1) % findHits.length);
  });

  const onKeydown = (event: KeyboardEvent): void => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "f") {
      event.preventDefault();
      findBar.hidden = false;
      findInput.focus();
      findInput.select();
      return;
    }
    if (event.key === "Escape" && !findBar.hidden) {
      findBar.hidden = true;
      textarea.focus();
      return;
    }
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      cancelSave();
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
    if (change.path === selectedPath && change.type === "update" && dirty) {
      // Someone else saved this note while we were typing: merge, don't clobber.
      try {
        // `content()` is the *local* document; the remote one is the file.
        const remote = kernel.fs.read(selectedPath);
        const local = textarea.value;
        if (remote === lastSynced || remote === local) return;
        const merged = merge3(lastSynced, local, remote, {
          local: t("you"),
          remote: t("the other window"),
          base: t("base"),
        });
        lastSynced = remote;
        if (!merged.clean) {
          remoteBar.hidden = false;
          remoteText.textContent = t("Someone else edited this note: {count} conflicting block(s).", {
            count: merged.conflicts,
          });
          return;
        }
        const caret = textarea.selectionStart;
        textarea.value = merged.text;
        contentLength = merged.text.length;
        textarea.setSelectionRange(Math.min(caret, merged.text.length), Math.min(caret, merged.text.length));
        dirty = true;
        scheduleHighlight();
        publishNote(merged.text);
        updateStatsSoon();
        ctx.notify(t("Merged an edit from another window."), "info");
      } catch {
        // A merge that cannot run is not worth breaking the editor over.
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
    // Guarded: openNote publishes the path back into the params, and a listener
    // that reopens what is already open is a loop.
    if (params.path && params.path !== selectedPath) openNote(params.path);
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
    if (saveTimer !== undefined) {
      cancelSave();
      save();
    }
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
