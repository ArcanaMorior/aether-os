import type { AppContext, AppModule } from "@/kernel/apps";
import type { HaloAction } from "@/shared/types";
import type { VfsNode } from "@/kernel/vfs";
import { basename, dirname, mediaOf, normalizePath } from "@/kernel/vfs";
import { impactOf } from "@/kernel/impact";
import { clear, el, setIconLabel, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { copyText } from "@/design/platform";
import { hasNativeDisk, pickTextFiles, saveTextToDisk } from "@/design/disk";
import {
  canMountFolder,
  clearMount,
  ensurePermission,
  loadMount,
  pickFolder,
  listFolderInventory,
  readFolderBlob,
  readFolderTree,
  removeDiskFile,
  saveMount,
  writeDiskFile,
  type MountRecord,
} from "@/design/mount";
import { renderMarkdown } from "@/shared/markdown";
import { diskImportName, isTextName, uniqueName } from "@/shared/disk";
import {
  mountFilePath,
  mountModeLabel,
  mountPathFor,
  planSync,
  relativeToMount,
  writeThroughAllowed,
} from "@/shared/mount";
import {
  debounce,
  formatBytes,
  formatRelative,
  sanitizeFileName,
} from "@/shared/util";
import "./files.css";
import { t } from "@/shared/i18n";

/**
 * A preview image, with a visible falling-out. A file that cannot be decoded shows
 * a zero-width box on WebKit — no placeholder, no alt text — so the pane looked
 * empty with no explanation. The name is the one thing that is certainly true.
 */
function previewImage(src: string, name: string): HTMLElement {
  const img = el("img", {
    className: "files-image",
    /* Not `loading="lazy"`: this is the one image the pane exists to show. */
    attrs: { src, alt: name, decoding: "async" },
  });
  img.addEventListener(
    "error",
    () => {
      const note = el("div", { className: "empty files-empty" }, [
        el("strong", { className: "truncate", text: name }),
        el("span", { className: "micro", text: t("Stored blob") }),
      ]);
      img.replaceWith(note);
    },
    { once: true },
  );
  return img;
}

function mount(ctx: AppContext): () => void {
  const { kernel } = ctx;
  const fs = kernel.fs;

  let selectedPath: string | null = null;
  let filter = "";
  let createKind: "file" | "dir" | null = null;
  let deleteArmed = false;
  let deleteTimer: ReturnType<typeof setTimeout> | undefined;

  const expanded = new Set<string>(["/"]);
  const treeEl = el("div", { className: "files-tree-body", attrs: { role: "tree" } });
  const treeCount = el("span", { className: "files-count mono", text: "0" });
  const filterInput = el("input", {
    className: "input files-filter",
    attrs: {
      type: "search",
      placeholder: t("Filter paths…"),
      "aria-label": t("Filter paths"),
      autocomplete: "off",
      spellcheck: "false",
    },
  });
  const createBar = el("form", { className: "files-create", attrs: { hidden: true } });
  const createInput = el("input", {
    className: "input",
    attrs: { placeholder: t("name.md"), "aria-label": t("New item name"), autocomplete: "off" },
  });
  createBar.append(createInput);
  const createHint = el("span", { className: "files-create-hint mono" });
  createBar.append(createHint);

  const newFileBtn = el("button", {
    className: "icon-btn",
    html: icon("plus", 15),
    attrs: { type: "button", title: t("New file"), "aria-label": t("New file") },
  });
  const newFolderBtn = el("button", {
    className: "icon-btn",
    html: icon("folder", 15),
    attrs: { type: "button", title: t("New folder"), "aria-label": t("New folder") },
  });
  const mountBtn = el("button", {
    className: "icon-btn",
    html: icon("external", 15),
    attrs: {
      type: "button",
      title: t("Mount a folder from disk…"),
      "aria-label": t("Mount a folder"),
      "data-role": "mount",
    },
  });
  const diskBtn = el("button", {
    className: "icon-btn",
    html: icon("upload", 15),
    attrs: {
      type: "button",
      title: t("Open from disk…"),
      "aria-label": t("Open from disk"),
      "data-role": "disk-import",
    },
  });

  const mountLabel = el("span", { className: "mono faint", text: "", dataset: { role: "mount-label" } });
  const mountModeBtn = el("button", {
    className: "chip mono",
    text: "",
    attrs: { type: "button", "data-role": "mount-mode", title: t("Change how the mounted folder is used") },
  });
  mountModeBtn.hidden = true;
  mountModeBtn.addEventListener("click", () => {
    if (!mount) return;
    const next = writeThroughAllowed(mount.record.mode) ? "read" : "write";
    mount.record.mode = next;
    void saveMount(mount.record);
    paintMountMode();
    ctx.notify(
      next === "write"
        ? t("Two-way: changes in the workspace are written to the folder.")
        : t("Read-only: the folder is mirrored in, your disk is untouched."),
      next === "write" ? "warn" : "info",
    );
  });

  const paintMountMode = (): void => {
    const mode = mount?.record.mode;
    mountModeBtn.hidden = !mount;
    mountModeBtn.textContent = mountModeLabel(mode);
    mountModeBtn.dataset.mode = writeThroughAllowed(mode) ? "write" : "read";
  };
  const breadcrumbEl = el("nav", { className: "files-crumbs", attrs: { "aria-label": t("Path") } });
  const metaEl = el("div", { className: "files-meta" });
  const previewEl = el("div", { className: "files-preview" });
  const statusEl = el("div", { className: "files-status" });

  const root = el("div", { className: "app files-app" }, [
    el("aside", { className: "files-side" }, [
      el("div", { className: "files-side-head" }, [
        el("span", { className: "micro", text: t("Files") }),
        treeCount,
        el("span", { className: "spacer" }),
        diskBtn,
        newFileBtn,
        newFolderBtn,
        mountBtn,
      ]),
      el("div", { className: "files-filter-wrap" }, [filterInput]),
      createBar,
      treeEl,
      el("div", { className: "files-side-foot" }, [
        el("span", { className: "micro", text: t("VFS") }),
        el("span", { className: "mono faint", text: t("memory · persisted") }),
        mountLabel,
        mountModeBtn,
      ]),
    ]),
    el("section", { className: "files-main" }, [
      el("header", { className: "files-head" }, [breadcrumbEl]),
      el("div", { className: "files-content" }, [metaEl, previewEl]),
      statusEl,
    ]),
  ]);
  ctx.root.append(root);

  const emitPath = ctx.pipes.output({
    id: "path",
    name: "Selected path",
    kind: "path",
    description: "The absolute path currently in focus",
  });

  const offPipeIn = ctx.pipes.input(
    {
      id: "path",
      name: "Reveal path",
      kind: "path",
      description: "Select an existing file or directory",
    },
    (envelope) => {
      const raw = typeof envelope.value === "string" ? envelope.value : envelope.preview;
      const value = raw.trim();
      if (!value) return;
      const path = normalizePath(value);
      if (fs.exists(path)) select(path);
      else ctx.notify(t("Pipe: path not found — {path}", { path }), "warn");
    },
  );

  const stopRenameCommand = ctx.commands.register({
    id: "rename",
    title: t("Files: rename selection"),
    prefix: "rename",
    detail: t("rename <name> renames the selected node in place"),
    keywords: ["files", "rename", "move", "name"],
    glyph: "edit",
    run: (arg) => {
      if (!selectedPath) {
        ctx.notify(t("Select a path in Files first."), "warn");
        return;
      }
      const name = arg.trim();
      if (name) renameTo(selectedPath, name);
      else beginRename(selectedPath);
    },
  });

  const stopDiskCommands = [
    ctx.commands.register({
      id: "import-disk",
      title: t("Files: import from disk"),
      prefix: "import",
      detail: t("import copies the text files you pick into the current folder"),
      keywords: ["disk", "file", "open", "upload", "import", "os", "folder"],
      glyph: "upload",
      run: () => {
        void importFromDisk();
      },
    }),
    ctx.commands.register({
      id: "mount",
      title: t("Files: mount a folder"),
      prefix: "mount",
      detail: t("mount links a folder on disk to the workspace, both ways"),
      keywords: ["mount", "folder", "disk", "sync", "link", "directory"],
      glyph: "external",
      run: () => {
        void (mount ? syncMount() : mountFolder());
      },
    }),
    ctx.commands.register({
      id: "unmount",
      title: t("Files: unmount the folder"),
      detail: t("Keep the mirror, stop writing to disk"),
      keywords: ["unmount", "detach", "folder", "disk"],
      glyph: "close",
      run: () => {
        void unmount();
      },
    }),
    ctx.commands.register({
      id: "save-disk",
      title: t("Files: save selection to disk"),
      detail: t("Write the selected file to a folder you choose"),
      keywords: ["disk", "save", "download", "export", "write"],
      glyph: "download",
      run: () => {
        void saveSelectionToDisk();
      },
    }),
  ];

  const parentForCreate = (): string => {
    if (!selectedPath) return "/";
    const node = fs.stat(selectedPath);
    if (node?.kind === "dir") return selectedPath;
    return dirname(selectedPath);
  };

  /**
   * Copies files chosen on disk into the current directory of the VFS. Names
   * are de-duplicated, binary/oversized files are counted out loud, and a
   * cancelled picker is silence rather than an error.
   */
  const importFromDisk = async (): Promise<void> => {
    const target = parentForCreate();
    const { files, tooLarge, cancelled } = await pickTextFiles();
    if (cancelled) return;
    let imported = 0;
    let lastPath = "";
    for (const file of files) {
      if (!isTextName(file.name)) continue;
      const taken = fs.list(target).map((node) => node.name);
      const name = uniqueName(diskImportName(file.name), taken);
      const path = target === "/" ? `/${name}` : `${target}/${name}`;
      fs.write(path, file.text);
      imported += 1;
      lastPath = path;
    }
    if (imported === 0) {
      ctx.notify(t("Nothing imported: no text files were selected."), "warn");
    } else {
      ctx.notify(
        t("Imported {count} file(s) from disk.", { count: imported }),
        "success",
      );
      if (fs.exists(lastPath)) select(lastPath);
    }
    if (tooLarge.length > 0) {
      ctx.notify(
        t("{count} file(s) skipped: larger than 1 MB.", { count: tooLarge.length }),
        "warn",
      );
    }
  };

  const saveSelectionToDisk = async (): Promise<void> => {
    if (!selectedPath) return;
    const node = fs.stat(selectedPath);
    if (!node || node.kind !== "file") {
      ctx.notify(t("Select a file to save it to disk."), "warn");
      return;
    }
    const path = selectedPath;
    const outcome = await saveTextToDisk(basename(path), fs.read(path));
    if (outcome === "saved") ctx.notify(t("Saved {name} to disk.", { name: basename(path) }), "success");
    if (outcome === "downloaded") ctx.notify(t("{name} downloaded.", { name: basename(path) }), "info");
    if (outcome === "failed") ctx.notify(t("Could not save {name}.", { name: basename(path) }), "error");
  };

  diskBtn.addEventListener("click", () => {
    void importFromDisk();
  });

  /* ——— Mounted folder ——————————————————————————————— */

  let mount: { record: MountRecord } | null = null;
  /** Files the mirror cannot hold (images, PDFs, archives), by absolute path. */
  let binaries = new Map<string, { relative: string; size: number }>();
  let previewUrl: string | null = null;
  const releasePreview = (): void => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  };
  let syncing = false;

  const writeThrough = async (path: string): Promise<void> => {
    // A mount is read-only until the operator turns it two-way: opening a folder
    // must never rewrite the user's files as a side effect of looking at them.
    if (!mount || syncing || !writeThroughAllowed(mount.record.mode)) return;
    const relative = relativeToMount(mount.record.mountPath, path);
    if (relative === null) return;
    if (!fs.exists(path)) {
      await removeDiskFile(mount.record.handle, relative);
      return;
    }
    const node = fs.stat(path);
    if (!node || node.kind !== "file") return;
    await writeDiskFile(mount.record.handle, relative, fs.read(path));
  };

  const writeThroughSoon = debounce((path: string) => {
    void writeThrough(path);
  }, 350);

  const applyTree = async (record: MountRecord, announce: boolean): Promise<void> => {
    const inventory = await listFolderInventory(record.handle).catch(() => ({ entries: [], skipped: 0 }));
    binaries = new Map(
      inventory.entries.map((entry) => [`${record.mountPath}/${entry.path}`, { relative: entry.path, size: entry.size }]),
    );
    const { entries, skipped, truncated } = await readFolderTree(record.handle);
    const mirror = new Map<string, string>();
    const walk = (path: string): void => {
      for (const node of fs.list(path)) {
        const child = path === "/" ? `/${node.name}` : `${path}/${node.name}`;
        if (node.kind === "dir") walk(child);
        else mirror.set(child, fs.read(child));
      }
    };
    if (fs.exists(record.mountPath)) walk(record.mountPath);

    const plan = planSync(record.mountPath, mirror, entries);
    syncing = true;
    try {
      if (!fs.exists(record.mountPath)) fs.mkdir(record.mountPath, { recursive: true });
      for (const entry of plan.write) {
        fs.write(mountFilePath(record.mountPath, entry.path), entry.text, { createParents: true });
      }
      for (const path of plan.remove) fs.remove(path, { recursive: true });
    } finally {
      syncing = false;
    }

    record.fileCount = entries.length;
    await saveMount(record);
    if (announce) {
      ctx.notify(
        t("Mounted {name}: {count} file(s), {skipped} skipped.", {
          name: record.name,
          count: entries.length,
          skipped,
        }),
        "success",
      );
    }
    if (truncated) {
      ctx.notify(
        t("The folder is larger than the mirror limit ({limit} files or depth {depth}).", {
          limit: 400,
          depth: 6,
        }),
        "warn",
      );
    }
    mountLabel.textContent = `${record.name} · ${entries.length}`;
    select(record.mountPath);
    renderTree();
    renderPreview();
  };

  const mountFolder = async (): Promise<void> => {
    const handle = await pickFolder();
    if (!handle) return;
    const granted = await ensurePermission(handle, { ask: true });
    if (!granted) {
      ctx.notify(t("Write access to the folder was refused."), "warn");
      return;
    }
    const mountPath = mountPathFor(handle.name, fs.list("/").map((node) => `/${node.name}`));
    const record: MountRecord = {
      mountPath,
      name: handle.name,
      handle,
      mountedAt: Date.now(),
      fileCount: 0,
    };
    // Read-only by default: the folder is mirrored in, the disk is untouched.
    record.mode = "read";
    mount = { record };
    await applyTree(record, false);
    mountBtn.dataset.state = "mounted";
    paintMountMode();
    ctx.notify(
      t("Mounted {name} read-only: {count} file(s) mirrored, nothing written.", {
        name: record.name,
        count: record.fileCount,
      }),
      "success",
    );
  };

  const syncMount = async (announce = true): Promise<void> => {
    if (!mount) {
      if (announce) ctx.notify(t("No folder is mounted."), "info");
      return;
    }
    const granted = await ensurePermission(mount.record.handle, { ask: false });
    if (!granted) {
      if (announce) ctx.notify(t("The browser no longer grants access to {name}.", { name: mount.record.name }), "warn");
      return;
    }
    await applyTree(mount.record, false);
    if (announce) ctx.notify(t("Synced {name} from disk.", { name: mount.record.name }), "success");
  };

  const unmount = async (): Promise<void> => {
    if (!mount) return;
    const name = mount.record.name;
    await clearMount();
    mount = null;
    delete mountBtn.dataset.state;
    mountLabel.textContent = "";
    paintMountMode();
    ctx.notify(t("{name} is no longer mounted; the mirror stays in the workspace.", { name }), "info");
  };

  mountBtn.addEventListener("click", () => {
    if (!canMountFolder()) {
      ctx.notify(t("This browser cannot mount folders. Use Open from disk instead."), "warn");
      return;
    }
    if (mount) void syncMount();
    else void mountFolder();
  });

  // Write-through: a change inside the mount reaches the real file.
  const offMount = kernel.bus.on("fs:change", (change) => {
    if (!mount || syncing) return;
    if (relativeToMount(mount.record.mountPath, change.path) === null) return;
    if (change.type === "update" || change.type === "create") writeThroughSoon(change.path);
    if (change.type === "delete") void writeThrough(change.path);
    if (change.type === "move" && change.from) void writeThrough(change.from);
  });

  // Restore a mount across reloads: same handle, no prompt unless asked.
  void (async () => {
    const record = await loadMount();
    if (!record) return;
    const granted = await ensurePermission(record.handle, { ask: false });
    mount = { record };
    mountBtn.dataset.state = granted ? "mounted" : "stale";
    mountModeBtn.hidden = false;
    paintMountMode();
    if (granted) {
      await syncMount(false);
    } else {
      mountLabel.textContent = `${record.name} · locked`;
      ctx.notify(
        t("{name} is still mounted but the browser asks for access again.", { name: record.name }),
        "info",
      );
    }
  })();

  const expandAncestors = (path: string, includeSelf = true): void => {
    const node = fs.stat(path);
    let current = includeSelf && node?.kind === "dir" ? path : dirname(path);
    while (current !== "/") {
      expanded.add(current);
      current = dirname(current);
    }
    expanded.add("/");
  };

  const resetDeleteArm = (): void => {
    deleteArmed = false;
    if (deleteTimer !== undefined) clearTimeout(deleteTimer);
    deleteTimer = undefined;
  };

  const treeButtons = (): HTMLButtonElement[] =>
    [...treeEl.querySelectorAll<HTMLButtonElement>(".tree-item[data-path]")];

  const buttonFor = (path: string): HTMLButtonElement | null =>
    treeButtons().find((button) => button.dataset.path === path) ?? null;

  /** Focus must survive the tree rebuild that every selection triggers. */
  const focusRow = (path: string): void => {
    const button = buttonFor(path);
    if (!button) return;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  };

  const applyRovingTabindex = (): void => {
    const buttons = treeButtons();
    const target = buttons.find((button) => button.dataset.path === selectedPath) ?? buttons[0];
    for (const button of buttons) button.tabIndex = button === target ? 0 : -1;
  };

  /** Rename a node in place: Arrow keys + F2 inside the tree, or the buttons. */
  const beginRename = (path: string): void => {
    if (path === "/") {
      ctx.notify(t("The workspace root cannot be renamed."), "warn");
      return;
    }
    const button = buttonFor(path);
    const label = button?.querySelector<HTMLElement>(".tree-name");
    if (!button || !label) {
      ctx.notify(t("Reveal the node in the tree, then rename it."), "info");
      return;
    }
    const original = basename(path);
    const input = el("input", {
      className: "tree-rename",
      attrs: {
        type: "text",
        "aria-label": t("New name for {name}", { name: original }),
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    input.value = original;
    label.replaceWith(input);

    let finished = false;
    const restore = (focusPath: string): void => {
      renderTree();
      focusRow(focusPath);
    };
    const cancel = (): void => {
      if (finished) return;
      finished = true;
      restore(path);
    };
    const commit = (): void => {
      if (finished) return;
      const raw = input.value.trim();
      if (!raw) {
        cancel();
        return;
      }
      if (sanitizeFileName(raw) === original) {
        finished = true;
        restore(path);
        return;
      }
      finished = true;
      if (!renameTo(path, raw)) {
        finished = false;
        input.focus();
        input.select();
      }
    };

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    });
    input.addEventListener("blur", () => {
      if (!finished) commit();
    });
    input.focus();
    const dot = original.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : original.length);
  };

  /** Shared by inline rename and the `rename <name>` intent. */
  const renameTo = (path: string, rawName: string): boolean => {
    if (path === "/") {
      ctx.notify(t("The workspace root cannot be renamed."), "warn");
      return false;
    }
    const nextName = sanitizeFileName(rawName);
    const parent = dirname(path);
    const target = parent === "/" ? `/${nextName}` : `${parent}/${nextName}`;
    if (target === path) return true;
    if (fs.exists(target)) {
      ctx.notify(t("“{name}” already exists in {parent}.", { name: nextName, parent }), "warn");
      return false;
    }
    try {
      const prefix = `${path}/`;
      for (const openPath of [...expanded]) {
        if (openPath === path || openPath.startsWith(prefix)) {
          expanded.delete(openPath);
          expanded.add(target + openPath.slice(path.length));
        }
      }
      fs.move(path, target);
      ctx.notify(
        t("Renamed {from} → {to}", { from: basename(path), to: basename(target) }),
        "success",
      );
      select(target);
      focusRow(target);
      return true;
    } catch (error) {
      ctx.notify(t("Rename failed: {error}", { error: (error as Error).message }), "error");
      return false;
    }
  };

  const select = (path: string, options: { expandSelf?: boolean } = {}): void => {
    const hadTreeFocus = treeEl.contains(document.activeElement);
    selectedPath = normalizePath(path);
    expandAncestors(selectedPath, options.expandSelf !== false);
    resetDeleteArm();
    renderTree();
    if (hadTreeFocus) focusRow(selectedPath);
    renderPreview();
    updateWidgets();
    emitPath(selectedPath);
  };

  const showNodeActions = (path: string, anchor: { x: number; y: number }): void => {
    const node = fs.stat(path);
    if (!node) return;
    const actions: HaloAction[] = [];
    if (node.kind === "file") {
      actions.push({
        id: "open-notes",
        label: t("Open in Notes"),
        glyph: "notes",
        run: () => {
          ctx.kernel.launch("notes", { path });
        },
      });
    }
    actions.push({
      id: "copy-path",
      label: t("Copy path"),
      glyph: "copy",
      run: async () => {
        const ok = await copyText(path);
        ctx.notify(
          ok ? t("Copied {path}", { path }) : t("Clipboard is unavailable."),
          ok ? "success" : "warn",
        );
      },
    });
    if (path !== "/") {
      actions.push({
        id: "rename",
        label: t("Rename"),
        glyph: "edit",
        run: () => beginRename(path),
      });
    }
    actions.push({
      id: "pipe",
      label: t("Pipe path"),
      glyph: "link",
      run: () => ctx.notify(t("Open Pipes (Alt+P) to route this path into another module."), "info"),
    });
    ctx.halo.show({ text: path, kind: "path", anchor: { ...anchor, width: 0, height: 0 }, actions });
  };

  const pushWidgets = (): void => {
    let files = 0;
    let dirs = 0;
    let bytes = 0;
    const walk = (path: string): void => {
      for (const node of fs.list(path)) {
        const childPath = path === "/" ? `/${node.name}` : `${path}/${node.name}`;
        if (node.kind === "dir") {
          dirs += 1;
          walk(childPath);
        } else {
          files += 1;
          bytes += new TextEncoder().encode(node.content).length;
        }
      }
    };
    walk("/");
    const selected = selectedPath ? basename(selectedPath) : "—";
    const ownLinks = kernel.pipes
      .getState()
      .links.filter((link) => link.from.startsWith("files::") || link.to.startsWith("files::")).length;
    ctx.setWidgets([
      { id: "files", label: t("Files"), value: String(files) },
      { id: "dirs", label: t("Directories"), value: String(dirs) },
      { id: "size", label: t("On disk"), value: formatBytes(bytes) },
      { id: "selected", label: t("Selected"), value: selected, hint: selectedPath ?? undefined },
      { id: "pipes", label: t("Pipes"), value: String(ownLinks), hint: ownLinks ? "live routing" : "Alt+P to connect" },
    ]);
  };
  const updateWidgets = debounce(pushWidgets, 120);

  const renderRow = (
    parent: HTMLElement,
    node: VfsNode,
    path: string,
    depth: number,
  ): void => {
    const isDir = node.kind === "dir";
    const isOpen = isDir && expanded.has(path);
    const row = el("div", {
      className: "tree-row",
      dataset: { active: String(path === selectedPath) },
    });
    row.style.setProperty("--depth", String(depth));
    const button = el("button", {
      className: "tree-item",
      attrs: { type: "button", role: "treeitem", "aria-expanded": isDir ? String(isOpen) : null },
      dataset: { path },
      title: path,
    });
    if (isDir) {
      button.append(
        el("span", {
          className: "tree-chevron",
          html: icon(isOpen ? "chevron-down" : "chevron-right", 12),
          dataset: { open: String(isOpen) },
        }),
      );
    } else {
      button.append(el("span", { className: "tree-chevron" }));
    }
    button.append(
      el("span", {
        className: "tree-icon",
        html: icon(isDir ? "folder" : "file", 14),
      }),
      el("span", { className: "tree-name truncate", text: node.name }),
    );
    if (!isDir) {
      button.append(
        el("span", {
          className: "tree-size mono",
          text: formatBytes(new TextEncoder().encode(node.content).length),
        }),
      );
    }
    button.draggable = true;
    button.addEventListener("dragstart", (event) => {
      event.dataTransfer?.setData("text/plain", path);
      event.dataTransfer?.setData("application/x-aether-path", path);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
    });
    button.addEventListener("click", () => {
      if (isDir && expanded.has(path)) {
        expanded.delete(path);
        select(path, { expandSelf: false });
        return;
      }
      if (isDir) expanded.add(path);
      select(path);
    });
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      select(path);
      showNodeActions(path, { x: event.clientX, y: event.clientY });
    });
    row.append(button);
    parent.append(row);
    if (isDir && isOpen) {
      for (const child of fs.list(path)) {
        const childPath = path === "/" ? `/${child.name}` : `${path}/${child.name}`;
        renderRow(parent, child, childPath, depth + 1);
      }
      // What the mirror cannot hold still belongs to the folder: images, PDFs,
      // archives are listed here, read-only, at their real size.
      renderBinaries(parent, path, depth + 1);
    }
  };

  const renderTree = (): void => {
    clear(treeEl);
    const allDirs = countDirs("/");
    setText(treeCount, String(allDirs));
    const query = filter.trim();
    if (query) {
      const matches = fs.search(query, 60);
      if (matches.length === 0) {
        treeEl.append(
          el("div", { className: "files-tree-empty faint", text: `No path matches “${query}”.` }),
        );
        applyRovingTabindex();
        return;
      }
      for (const match of matches) {
        const row = el("div", {
          className: "tree-row",
          dataset: { active: String(match.path === selectedPath) },
        });
        const button = el("button", {
          className: "tree-item tree-item--flat",
          attrs: { type: "button" },
          dataset: { path: match.path },
          title: match.path,
        });
        button.append(
          el("span", {
            className: "tree-icon",
            html: icon(match.node.kind === "dir" ? "folder" : "file", 14),
          }),
          el("span", { className: "tree-name truncate", text: match.path }),
        );
        button.addEventListener("click", () => select(match.path));
        button.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          select(match.path);
          showNodeActions(match.path, { x: event.clientX, y: event.clientY });
        });
        row.append(button);
        treeEl.append(row);
      }
      applyRovingTabindex();
      return;
    }

    const rootNode = fs.stat("/");
    if (!rootNode) {
      applyRovingTabindex();
      return;
    }
    renderRow(treeEl, rootNode, "/", 0);
    applyRovingTabindex();
  };

  /** Binary children of a directory, shown but never written. */
  const renderBinaries = (parent: HTMLElement, dirPath: string, depth: number): void => {
    if (!mount) return;
    const prefix = dirPath === "/" ? "" : `${dirPath}/`;
    const rows = [...binaries.entries()]
      // The inventory lists every file; the tree shows the ones the mirror does
      // not already hold, or a text file would appear twice.
      .filter(([absolute]) => !fs.exists(absolute))
      .filter(([absolute]) => absolute.startsWith(prefix) && !absolute.slice(prefix.length).includes("/"))
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [absolute, entry] of rows) {
      const row = el("div", {
        className: "tree-row",
        dataset: { active: String(absolute === selectedPath), binary: "true" },
      });
      row.style.setProperty("--depth", String(depth));
      const button = el("button", {
        className: "tree-item tree-item--binary",
        attrs: { type: "button", role: "treeitem", "data-binary": "true" },
        dataset: { path: absolute },
        title: `${absolute} · ${formatBytes(entry.size)} · read-only`,
      });
      button.append(
        el("span", { className: "tree-chevron" }),
        el("span", { className: "tree-icon", html: icon("eye", 14) }),
        el("span", { className: "tree-name truncate", text: absolute.slice(prefix.length) }),
        el("span", { className: "tree-readonly mono", text: formatBytes(entry.size) }),
      );
      button.addEventListener("click", () => select(absolute));
      row.append(button);
      parent.append(row);
    }
  };

  const countDirs = (path: string): number => {
    let count = 1;
    for (const node of fs.list(path)) {
      if (node.kind === "dir") {
        count += countDirs(path === "/" ? `/${node.name}` : `${path}/${node.name}`);
      }
    }
    return count;
  };

  const renderBreadcrumb = (path: string): void => {
    clear(breadcrumbEl);
    const rootButton = el("button", {
      className: "crumb micro",
      attrs: { type: "button" },
      text: "/",
    });
    rootButton.addEventListener("click", () => select("/"));
    breadcrumbEl.append(rootButton);
    if (path === "/") return;
    const parts = path.split("/").filter(Boolean);
    let current = "";
    parts.forEach((part, index) => {
      current += `/${part}`;
      const target = current;
      const crumb = el("button", {
        className: "crumb",
        attrs: { type: "button" },
        text: part,
      });
      crumb.dataset.last = String(index === parts.length - 1);
      crumb.addEventListener("click", () => {
        const node = fs.stat(target);
        select(node?.kind === "dir" ? target : dirname(target));
      });
      breadcrumbEl.append(el("span", { className: "crumb-sep", text: "/" }), crumb);
    });
  };

  const renderBinaryPreview = async (absolute: string): Promise<void> => {
    if (!mount) return;
    const entry = binaries.get(absolute);
    if (!entry) return;
    releasePreview();
    clear(metaEl);
    clear(previewEl);
    renderBreadcrumb(dirname(absolute));
    const name = absolute.split("/").pop() ?? absolute;
    metaEl.append(
      el("div", { className: "files-meta-main" }, [
        el("span", { className: "files-meta-kind micro", text: t("File · read-only") }),
        el("h2", { className: "files-meta-name", text: name }),
        el("span", { className: "files-meta-path mono truncate", text: absolute }),
      ]),
      el("div", { className: "files-meta-actions" }, [
        el("span", { className: "mono faint", text: formatBytes(entry.size) }),
      ]),
    );

    const keep = el("button", {
      className: "btn btn--sm",
      html: `${icon("save", 12)}<span>${t("Keep a copy")}</span>`,
      attrs: { type: "button", "data-role": "blob-keep", title: t("Store these bytes in the workspace, addressed by their hash") },
    });
    keep.addEventListener("click", () => {
      void (async () => {
        const source = await readFolderBlob(mount?.record.handle ?? null as never, entry.relative);
        if (!source) return;
        const bytes = new Uint8Array(await source.arrayBuffer());
        const stored = await kernel.blobs.put(bytes, entry.relative);
        kernel.notify(
          typeof stored === "string"
            ? stored
            : t("Kept {name} in the workspace as {ref}.", { name: entry.relative, ref: stored.ref }),
          typeof stored === "string" ? "warn" : "success",
        );
      })();
    });
    const metaActions = metaEl.querySelector<HTMLElement>(".files-meta-actions");
    metaActions?.append(keep);

    const blob = await readFolderBlob(mount.record.handle, entry.relative);
    if (!blob) {
      previewEl.append(
        el("div", { className: "empty files-empty" }, [
          el("strong", { text: t("Could not read this file") }),
          el("span", { text: t("The browser may have lost access to the folder.") }),
        ]),
      );
      return;
    }
    previewUrl = URL.createObjectURL(blob);
    const lower = name.toLowerCase();
    if (/\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/.test(lower)) {
      previewEl.append(previewImage(previewUrl, name));
      return;
    }
    if (/\.pdf$/.test(lower)) {
      previewEl.append(
        el("iframe", {
          className: "files-pdf",
          attrs: { src: previewUrl, title: name },
        }),
      );
      return;
    }
    previewEl.append(
      el("div", { className: "empty files-empty" }, [
        el("span", { html: icon("file", 24) }),
        el("strong", { text: t("No preview for this file type") }),
        el("span", { text: t("It is listed at its real size and can be opened from your file manager.") }),
      ]),
    );
  };

  /** A blob is a VFS file of base64 bytes: preview it from the store. */
  const renderBlobPreview = (path: string): boolean => {
    if (!path.startsWith("/system/blobs/")) return false;
    const hash = path.slice("/system/blobs/".length).split(".")[0] ?? "";
    const url = kernel.blobs.url(hash);
    if (!url) return false;
    clear(metaEl);
    clear(previewEl);
    const name = hash.slice(0, 12);
    metaEl.append(
      el("div", { className: "files-meta-main" }, [
        el("span", { className: "files-meta-kind micro", text: t("Stored blob") }),
        el("h2", { className: "files-meta-name", text: name }),
        el("span", { className: "files-meta-path mono truncate", text: path }),
      ]),
    );
    if (/\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(path)) {
      previewEl.append(previewImage(url, name));
    } else if (/\.pdf$/i.test(path)) {
      previewEl.append(el("iframe", { className: "files-pdf", attrs: { src: url, title: name } }));
    } else {
      previewEl.append(el("div", { className: "empty files-empty" }, [el("strong", { text: t("Stored blob") })]));
    }
    return true;
  };

  const renderPreview = (): void => {
    if (selectedPath && renderBlobPreview(selectedPath)) return;
    // Same rule as the tree: a path the mirror holds is previewed from the VFS,
    // not from the mount's binary inventory.
    if (selectedPath && binaries.has(selectedPath) && !fs.exists(selectedPath)) {
      void renderBinaryPreview(selectedPath);
      return;
    }
    releasePreview();
    clear(metaEl);
    clear(previewEl);
    clear(statusEl);
    if (!selectedPath) {
      renderBreadcrumb("/");
      previewEl.append(
        el("div", { className: "empty files-empty" }, [
          el("span", { html: icon("layers", 24) }),
          el("strong", { text: t("No path selected") }),
          el("span", { text: t("Choose a node in the tree, or type “find” in the intent bar.") }),
        ]),
      );
      return;
    }

    const node = fs.stat(selectedPath);
    if (!node) {
      selectedPath = null;
      renderPreview();
      return;
    }
    renderBreadcrumb(selectedPath);

    metaEl.append(
      el("div", { className: "files-meta-main" }, [
        el("span", { className: "files-meta-kind micro", text: node.kind === "dir" ? "Directory" : "File" }),
        el("h2", { className: "files-meta-name", text: basename(selectedPath) || "/" }),
        el("span", { className: "files-meta-path mono truncate", text: selectedPath }),
      ]),
      el("div", { className: "files-meta-actions" }),
    );
    const actions = metaEl.querySelector<HTMLElement>(".files-meta-actions");
    if (!actions) return;

    if (node.kind === "file") {
      const openBtn = el("button", {
        className: "btn btn--sm",
        html: `${icon("edit", 13)}<span>${t("Open in Notes")}</span>`,
        attrs: { type: "button" },
      });
      openBtn.addEventListener("click", () => kernel.launch("notes", { path: selectedPath ?? "/" }));
      actions.append(openBtn);

      const diskLabel = hasNativeDisk() ? t("Save to disk") : t("Download");
      const downloadBtn = el("button", {
        className: "btn btn--sm",
        html: `${icon("download", 13)}<span>${diskLabel}</span>`,
        attrs: {
          type: "button",
          title: hasNativeDisk() ? t("Write this file to a folder on disk") : t("Download this file"),
          "data-role": "disk-save",
        },
      });
      downloadBtn.addEventListener("click", () => {
        void saveSelectionToDisk();
      });
      actions.append(downloadBtn);
    }

    const haloBtn = el("button", {
      className: "btn btn--sm",
      html: `${icon("copy", 13)}<span>${t("Actions")}</span>`,
      attrs: { type: "button", "aria-label": t("Show contextual actions") },
    });
    haloBtn.addEventListener("click", () => {
      if (!selectedPath) return;
      const rect = haloBtn.getBoundingClientRect();
      showNodeActions(selectedPath, { x: rect.x + rect.width / 2, y: rect.y });
    });
    actions.append(haloBtn);

    const renameBtn = el("button", {
      className: "btn btn--sm",
      html: `${icon("edit", 13)}<span>${t("Rename")}</span>`,
      attrs: {
        type: "button",
        "aria-label": t("Rename selected node"),
        disabled: selectedPath === "/",
        title: selectedPath === "/" ? "The workspace root cannot be renamed" : "Rename (F2 in the tree)",
      },
    });
    renameBtn.addEventListener("click", () => {
      if (selectedPath) beginRename(selectedPath);
    });
    actions.append(renameBtn);

    const deleteBtn = el("button", {
      className: "btn btn--sm",
      html: `${icon("trash", 13)}<span>${t("Delete")}</span>`,
      attrs: {
        type: "button",
        "aria-label": t("Delete selected node"),
        disabled: selectedPath === "/",
        title: selectedPath === "/" ? "The workspace root cannot be deleted" : undefined,
      },
    });
    deleteBtn.addEventListener("click", () => {
      if (!selectedPath) return;
      if (!deleteArmed) {
        deleteArmed = true;
        deleteBtn.dataset.variant = "danger";
        setIconLabel(deleteBtn, icon("alert", 13), t("Confirm delete"));
        // The arrow of `why`: what would stop working if this went away.
        const impact = impactOf(selectedPath, {
          index: kernel.index,
          rules: kernel.rules,
          lenses: kernel.lenses,
          recipes: kernel.recipes,
        });
        if (impact.total > 0) {
          ctx.notify(
            t("{count} things depend on this: {list}", {
              count: impact.total,
              list: [...impact.inbound, ...impact.rules, ...impact.lenses, ...impact.recipes]
                .slice(0, 3)
                .join(", "),
            }),
            "warn",
          );
        }
        if (deleteTimer !== undefined) clearTimeout(deleteTimer);
        deleteTimer = setTimeout(() => {
          resetDeleteArm();
          deleteBtn.removeAttribute("data-variant");
          setIconLabel(deleteBtn, icon("trash", 13), t("Delete"));
        }, 3200);
        return;
      }
      const target = selectedPath;
      const parent = dirname(target);
      try {
        const removed = fs.remove(target, { recursive: true });
        ctx.notify(
          removed === 1
            ? t("Deleted {path} · {count} node", { path: target, count: removed })
            : t("Deleted {path} · {count} nodes", { path: target, count: removed }),
          "success",
        );
        resetDeleteArm();
        select(fs.stat(parent) ? parent : "/");
      } catch (error) {
        ctx.notify(t("Delete failed: {error}", { error: (error as Error).message }), "error");
      }
    });
    actions.append(deleteBtn);

    if (node.kind === "dir") {
      const children = fs.list(selectedPath);
      previewEl.append(
        el("div", { className: "files-dir-summary" }, [
          el("span", { className: "mono", text: `${children.length} entries` }),
          el("span", { className: "faint", text: t("Click a row to descend.") }),
        ]),
      );
      const table = el("div", { className: "files-table" });
      for (const child of children) {
        const childPath = selectedPath === "/" ? `/${child.name}` : `${selectedPath}/${child.name}`;
        const row = el("button", { className: "files-table-row", attrs: { type: "button" } });
        row.append(
          el("span", {
            className: "files-table-icon",
            html: icon(child.kind === "dir" ? "folder" : "file", 15),
          }),
          el("span", { className: "files-table-name truncate", text: child.name }),
          el("span", {
            className: "files-table-meta mono",
            text: child.kind === "dir" ? "dir" : formatBytes(new TextEncoder().encode(child.content).length),
          }),
          el("span", { className: "files-table-date mono", text: formatRelative(child.updatedAt) }),
        );
        row.addEventListener("click", () => select(childPath));
        row.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          select(childPath);
          showNodeActions(childPath, { x: event.clientX, y: event.clientY });
        });
        table.append(row);
      }
      previewEl.append(table);
      setText(statusEl, t("{count} entries · {path}", { count: children.length, path: selectedPath }));
      return;
    }

    const content = node.content;
    const kind = mediaOf(node.name);
    previewEl.append(
      el("div", { className: "files-doc" }, [
        kind === "markdown"
          ? el("article", { className: "files-doc-md", html: renderMarkdown(content) })
          : el("pre", { className: "files-code" }, [
              el("code", { text: content || t("(empty file)") }),
            ]),
      ]),
    );
    setText(
      statusEl,
      t("{size} · updated {time} · {kind}", {
        size: formatBytes(new TextEncoder().encode(content).length),
        time: formatRelative(node.updatedAt),
        kind,
      }),
    );
  };

  const beginCreate = (kind: "file" | "dir"): void => {
    createKind = kind;
    const parent = parentForCreate();
    expandAncestors(parent);
    createBar.hidden = false;
    createInput.value = "";
    createInput.placeholder = kind === "file" ? t("name.md") : t("folder-name");
    setText(createHint, t("in {parent}", { parent }));
    createInput.focus();
  };

  const cancelCreate = (): void => {
    createKind = null;
    createBar.hidden = true;
    createInput.value = "";
  };

  const commitCreate = (): void => {
    if (!createKind) return;
    const raw = createInput.value.trim();
    if (!raw) {
      cancelCreate();
      return;
    }
    const parent = parentForCreate();
    let name = sanitizeFileName(raw);
    if (createKind === "file" && !/\.[a-z0-9]+$/i.test(name)) name = `${name}.md`;
    const path = parent === "/" ? `/${name}` : `${parent}/${name}`;
    try {
      if (fs.exists(path)) {
        ctx.notify(t("“{name}” already exists.", { name }), "warn");
        return;
      }
      if (createKind === "file") fs.write(path, "");
      else fs.mkdir(path);
      ctx.notify(t("Created {path}", { path }), "success");
      cancelCreate();
      select(path);
    } catch (error) {
      ctx.notify(t("Could not create: {error}", { error: (error as Error).message }), "error");
    }
  };

  filterInput.addEventListener("input", () => {
    filter = filterInput.value;
    renderTree();
  });

  // Roving focus over the visible rows: arrows move selection, F2 renames.
  treeEl.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const buttons = treeButtons();
    if (buttons.length === 0) return;
    const focused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.closest<HTMLButtonElement>(".tree-item[data-path]")
        : null;
    const index = focused ? buttons.indexOf(focused) : -1;
    const currentPath = focused?.dataset.path ?? selectedPath;
    if (!currentPath) return;

    const moveTo = (path: string): void => {
      if (path !== selectedPath) select(path, { expandSelf: false });
      focusRow(path);
    };
    const toggleDir = (path: string): void => {
      if (expanded.has(path)) {
        expanded.delete(path);
        select(path, { expandSelf: false });
      } else {
        expanded.add(path);
        select(path);
      }
      focusRow(path);
    };
    const firstChild = (path: string): string | null => {
      const child = fs.list(path)[0];
      if (!child) return null;
      return path === "/" ? `/${child.name}` : `${path}/${child.name}`;
    };

    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        const next = buttons[index < 0 ? 0 : Math.min(index + 1, buttons.length - 1)];
        if (next?.dataset.path) moveTo(next.dataset.path);
        break;
      }
      case "ArrowUp": {
        event.preventDefault();
        const previous = buttons[Math.max(index - 1, 0)];
        if (previous?.dataset.path) moveTo(previous.dataset.path);
        break;
      }
      case "ArrowRight": {
        const node = fs.stat(currentPath);
        if (node?.kind !== "dir") break;
        event.preventDefault();
        if (!expanded.has(currentPath)) toggleDir(currentPath);
        else {
          const child = firstChild(currentPath);
          if (child) moveTo(child);
        }
        break;
      }
      case "ArrowLeft": {
        event.preventDefault();
        const node = fs.stat(currentPath);
        if (node?.kind === "dir" && expanded.has(currentPath)) toggleDir(currentPath);
        else if (currentPath !== "/") moveTo(dirname(currentPath));
        break;
      }
      case "Home": {
        event.preventDefault();
        if (buttons[0]?.dataset.path) moveTo(buttons[0].dataset.path);
        break;
      }
      case "End": {
        event.preventDefault();
        const last = buttons[buttons.length - 1];
        if (last?.dataset.path) moveTo(last.dataset.path);
        break;
      }
      case "Enter": {
        const node = fs.stat(currentPath);
        if (node?.kind === "file" && !event.repeat) {
          event.preventDefault();
          kernel.launch("notes", { path: currentPath });
        }
        break;
      }
      case "F2": {
        event.preventDefault();
        beginRename(currentPath);
        break;
      }
      default:
        break;
    }
  });
  newFileBtn.addEventListener("click", () => beginCreate("file"));
  newFolderBtn.addEventListener("click", () => beginCreate("dir"));
  createBar.addEventListener("submit", (event) => {
    event.preventDefault();
    commitCreate();
  });
  createInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelCreate();
    }
  });

  const offFs = kernel.bus.on("fs:change", (change) => {
    if (selectedPath && !fs.exists(selectedPath)) {
      const parent = dirname(selectedPath);
      selectedPath = fs.stat(parent) ? parent : "/";
    }
    renderTree();
    renderPreview();
    updateWidgets();
    if (change.type === "delete" && change.path === "/") {
      cancelCreate();
    }
  });

  const offPipeChange = kernel.bus.on("pipe:change", () => updateWidgets());

  const offParams = ctx.onParams((params) => {
    if (params.query !== undefined) {
      filter = params.query;
      filterInput.value = params.query;
      renderTree();
    }
    if (params.path) {
      if (fs.exists(params.path)) select(params.path);
    }
    if (params.create === "file" || params.create === "dir") beginCreate(params.create);
    if (params.focusSearch === "1") {
      filterInput.focus();
      filterInput.select();
    }
  });

  if (ctx.params.query) {
    filter = ctx.params.query;
    filterInput.value = ctx.params.query;
  }
  if (ctx.params.path && fs.exists(ctx.params.path)) {
    select(ctx.params.path);
  } else if (ctx.params.query) {
    renderTree();
    renderPreview();
    updateWidgets();
  } else {
    select("/");
  }
  if (ctx.params.create === "file" || ctx.params.create === "dir") beginCreate(ctx.params.create);

  pushWidgets();

  return () => {
    offPipeIn();
    offPipeChange();
    offFs();
    offParams();
    stopRenameCommand();
    offMount();
    for (const stop of stopDiskCommands) stop();
    if (deleteTimer !== undefined) clearTimeout(deleteTimer);
    updateWidgets.cancel();
  };
}

export const module: AppModule = { mount };
