import type { VirtualFileSystem } from "./vfs";

/**
 * The workspace you land in. Written as content, not chrome: the product
 * explains itself through its own file system.
 */
export function seedWorkspace(fs: VirtualFileSystem): void {
  fs.mkdir("/notes", { recursive: true });
  fs.mkdir("/projects", { recursive: true });
  fs.mkdir("/projects/atlas", { recursive: true });
  fs.mkdir("/system", { recursive: true });
  fs.mkdir("/data", { recursive: true });

  fs.write(
    "/notes/Welcome.md",
    [
      "# Welcome to AETHER",
      "",
      "This is not a desktop. There are no windows to arrange, no icons to tidy.",
      "There is one stage, one intent line, and as little chrome as the work allows.",
      "",
      "## Move",
      "",
      "- Press **Command + K** (or **Ctrl + K**) to summon the intent bar.",
      "- Type what you want: `open files`, `theme light`, `find welcome`, `new note Field log`.",
      "- Press **Alt + 1…7** to jump between modules without aiming at anything.",
      "- Press **?** to see the complete keymap.",
      "",
      "## Four things this does that a file manager does not",
      "",
      "Write this line in any note and watch **Digest** (Alt+7): the task is",
      "collected without opening anything.",
      "",
      "- [ ] sistemare il tetto #oggi",
      "",
      "Then ask the workspace a question in the intent bar — not a search, a query:",
      "",
      "```",
      "tag:oggi state:open",
      "path:/projects/** has:link",
      "```",
      "",
      "Rules can be judged before you trust them: `whatif` replays the timeline",
      "through a rule and tells you how many writes — and how many duplicates —",
      "it would have produced. Nothing is written.",
      "",
      "And `!git status` runs on your machine, through a bridge you start and allow.",
      "See `docs/ONBOARDING.md` for the five-minute version.",
      "",
      "## What is real",
      "",
      "The file system, processes, command bar, terminal and persistence are real.",
      "Notes are files under `/notes`. The terminal writes to the same tree the",
      "explorer reads. The monitor observes the actual event bus.",
      "",
      "```ts",
      "// Adding a module does not touch the kernel.",
      "export default {",
      "  mount(ctx) {",
      "    ctx.setTitle('My module');",
      "    ctx.setWidgets([{ id: 'items', label: 'Items', value: '0' }]);",
      "  },",
      "};",
      "```",
      "",
      "> Everything you save survives a reload. Everything is local.",
      "",
      "— AETHER OS, 0.1",
      "",
      "## The line that makes a panel appear",
      "",
      "The last line of this note is a directive, not prose. It asks the workspace",
      "to keep that query in view: look at the top right of the window — a panel is",
      "already there, listing every open task in the workspace.",
      "",
      "Add another open task a few lines above and watch the number go up by",
      "itself. Then delete the line below: the panel goes with it. That is the whole",
      "idea — a note is not a document you read, it is a thing the system obeys.",
      "",
      "#watch state:open",
    ].join("\n"),
  );

  fs.write(
    "/notes/Field notes.md",
    [
      "# Field notes",
      "",
      "## On restraint",
      "",
      "A screen is a budget. Every border, label and animation spends attention.",
      "If an element does not help the current intent, it waits outside the stage.",
      "",
      "## On speed",
      "",
      "- One synchronous event bus, no framework diffing the world.",
      "- Modules load lazily; their CSS ships with them.",
      "- Animations only touch `transform` and `opacity`.",
      "",
      "## Open questions",
      "",
      "1. Can the context rail become fully predictive?",
      "2. What is the right gesture for two modules side by side?",
      "3. When should the interface speak, and when should it stay silent?",
    ].join("\n"),
  );

  fs.write(
    "/projects/atlas/README.md",
    [
      "# Project Atlas",
      "",
      "A sample project living in the virtual workspace.",
      "",
      "| Layer | Responsibility |",
      "| --- | --- |",
      "",
      "Pin a note beside the code. Let the monitor watch the cost.",
      "",
      "```",
      "kernel  → processes, vfs, intents, persistence",
      "shell   → stage, rail, context, command bar",
      "apps    → isolated modules, lazy loaded",
      "```",
    ].join("\n"),
  );

  fs.write(
    "/system/manifest.md",
    [
      "# System manifest",
      "",
      "**AETHER OS 0.1** — spatial, intent-driven workspace.",
      "",
      "## Layers",
      "",
      "- `src/kernel` — event bus, virtual filesystem, process table, intents, persistence.",
      "- `src/shell` — stage, module rail, context rail, intent bar, toasts, keymap.",
      "- `src/design` — tokens, base styles, accessible primitives, vector icons.",
      "- `src/apps` — notes, files, monitor, terminal, settings.",
      "",
      "## Guarantees",
      "",
      "- No runtime dependencies.",
      "- No global re-render: each module owns its DOM.",
      "- Every module can be removed without editing the kernel.",
      "- `prefers-reduced-motion` is respected at the token level.",
    ].join("\n"),
  );

  fs.write(
    "/system/keymap.md",
    [
      "# Keymap",
      "",
      "| Keys | Action |",
      "| --- | --- |",
      "| Cmd/Ctrl + K | Focus the intent bar |",
      "| Esc | Dismiss results, return to the stage |",
      "| Alt + 1…7 | Open or focus a module |",
      "| Cmd/Ctrl + Shift + T | Toggle light/dark |",
      "| Cmd/Ctrl + W | Close the active module |",
      "| ? | Show this keymap in the shell |",
      "",
      "Inside Notes: **Cmd/Ctrl + S** saves, **Cmd/Ctrl + Enter** toggles preview.",
      "Inside Terminal: **↑ / ↓** walks command history, **Tab** completes.",
    ].join("\n"),
  );

  fs.write(
    "/data/session.json",
    JSON.stringify(
      {
        os: "aether",
        version: "0.1.0",
        workspace: "local",
        modules: ["notes", "files", "monitor", "terminal", "settings"],
        persisted: true,
      },
      null,
      2,
    ),
  );
}
