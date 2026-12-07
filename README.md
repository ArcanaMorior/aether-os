# AETHER OS

**A workspace that behaves like an operating system — in a browser tab.**

No floating windows, no desktop icons, no taskbar graveyard. One stage, one
intent line, and a rail of instruments that appears only when it earns the space —
on top of a typed kernel, a virtual filesystem, a timeline you can scrub, and
modules you install with the capabilities they declare.

`AGPL-3.0` · `zero runtime dependencies` · `TypeScript strict` · `428 unit · 134 e2e` · `8 languages`

> **This repository has a mirror on GitHub** (`github.com/ArcanaMorior/aether-os`).
> Development, issues and releases live on Codeberg; the mirror exists so the code
> stays reachable when the forge does not.

### ▶ [Open it — nothing to install](https://arcana_morior.codeberg.page/aether-os/)

That link is the real thing: the production build, running the same code as this
repository. No account, no sign-up, no download — and it installs as an **app**
(icon, own window, works offline): use the browser's *Install* command, or run
`install` in the intent bar.

![AETHER OS: the stage, the intent bar ranking modules, the instruments rail](docs/screenshots/02-intent-bar.png)

<sub>Production build, nothing staged. [The demo (1.4 MB)](docs/screenshots/demo.gif) shows time travel, pipes and the split stage moving.</sub>

<details open>
<summary><b>Contents</b></summary>

| Understand | Use | Build | Take part |
| --- | --- | --- | --- |
| [What it actually is](#what-it-actually-is) | [Sixty seconds](#sixty-seconds) | [Build a module in a few minutes](#build-a-module-in-a-few-minutes) | [Where to look](#where-to-look) |
| [Who it is for](#who-it-is-for) | [The first minute](#the-first-minute) | [Modules: the platform](#modules-the-platform) | [Contributing](#contributing) |
| [Why it is different](#why-it-is-different) | [Files beyond text](#files-beyond-text) | [Verification](#verification) | [License](#license) |
| [The workspace](#the-workspace) | [Languages](#languages) | [Deploy](#deploy) | [Known limits](#known-limits) |
| [The core interactions](#the-core-interactions) | [Themes and tokens](#themes-and-tokens) | [Performance and compatibility](#performance-and-compatibility) | [See it](#see-it) |
| [Architecture](#architecture) | [Quick start](#quick-start) | | |
</details>

## What it actually is

An operating-system exercise that happens to run in a tab, built until the
claims were true rather than until the screenshots looked right.

- **A kernel, not a metaphor.** One write sink for the whole workspace, which is
  why the audit can attribute every write to its cause, the timeline can replay
  it, and `why` can show a chain: this line ← this rule ← this save.
- **Time as an axis.** Every state is a diff snapshot; branches are a pointer;
  the rail above the console *is* the timeline. Drag it and the stage is an
  earlier moment. Fork it, compare two branches, adopt what the other one has.
- **Queries, not folders.** `tag:#oggi state:open since:7d` is a question answered
  by an incremental index — and a lens keeps that answer on the stage, live.
- **Modules with a leash.** A module declares `fs:read /notes/**` and receives a
  filtered filesystem, nothing else. Page, worker or WebAssembly; signed before
  it runs; a catalog that shows the capability delta before an update.
- **The tab is the whole app.** IndexedDB with optional encryption at rest, an
  offline service worker, and one thing outside the browser: a loopback daemon
  you start yourself, with an allowlist of binaries.

## What it is not

Said here so nobody has to find out later:

- **Not a window manager**, not a Linux distribution, not an operating system for
  your machine — the machine's OS keeps doing that.
- **No account, no telemetry, no marketplace, no background sync.** What you
  write stays in your browser profile until you export it.
- **0.x.** Interfaces and file formats can still move; the stored envelope
  migrates on read, and a payload from a newer version is never overwritten.
- **Eight languages are complete** — English, Italiano, Español, Français,
  Deutsch, Русский, 简体中文, हिन्दी — each 825 strings (829 entries once plural
  forms are counted), and the picker only ever offers a language whose every
  string is translated (`npm run i18n:audit`).
  Seven of them are drafts awaiting a native reader.
- **Not for teams editing one document.** Conflicts are a line merge with
  markers, not CRDT text; sharing is a digest-verified artifact, not a live session.

## Who it is for

Not everyone, on purpose. If your work looks like one of these four, the first
minute should feel designed for you — and each row is a **preset you can open
today** (`preset` in the intent bar), so the claim and the product are the same
thing rather than a wish.

| If your work is… | What pays off first | Preset |
| --- | --- | --- |
| **Security research** — findings, hypotheses, evidence that must survive a handoff | `why` shows which write caused which; a branch per hypothesis; a digest-verified bundle to hand over | Security notebook |
| **Research and long-form writing** — sources, open questions, drafts you cut | a pinned lens keeps *what is unfinished* on screen while you write; time travel keeps the version you deleted | Research and long-form writing |
| **Operations** — deploy checklists, incidents written while they happen | `!kubectl get` through the bridge and its allowlist; a rule that speaks when a `#sev1` note opens | Runbook and incidents |
| **Teaching** — a syllabus, exercises, grading | `whatif` replays a rule over the past, so a class sees the decision before it acts | Course and teaching |

Two more kinds of person it fits without any preset: someone who already thinks in
commands (a terminal, VS Code, Emacs) and someone who wants their notes to stay
plain files they can read in ten years.

**Who it is not for**: the mouse-first desktop user, a team co-writing one
document, and anyone who wants an account and a marketplace. The longer version is
in [What it is not](#what-it-is-not).

## Sixty seconds

**To look at it:** open [the live build](https://arcana_morior.codeberg.page/aether-os/)
— nothing to install.

**To run it yourself** (Node 22.12+):

```bash
npm install
npm run dev        # http://localhost:5173
npm run verify     # typecheck + unit + build + gzip budget — one command, all gates
```

Then try these four, in this order:

| Type this | What happens |
| --- | --- |
| `- [ ] tetto #oggi` in any note | the line appears in **Digest** without you opening it |
| `tag:#oggi state:open` in the intent bar | the workspace answers a query, then click a chip to learn the syntax |
| `whatif` | a rule is replayed over the past *before* you enable it |
| `!git status` | runs on your machine, through the bridge you started and allowed |

## Where to look

| If you want to… | Read |
| --- | --- |
| understand the shape of the codebase | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — five invariants, and where a feature goes |
| write a module | [`docs/MODULES.md`](docs/MODULES.md) · [`docs/RECIPES.md`](docs/RECIPES.md) |
| start from a workspace for your kind of work | [`docs/PRESETS.md`](docs/PRESETS.md) — security, research, operations, teaching |
| know what the system notices by itself | [`docs/SENSES.md`](docs/SENSES.md) |
| add a language | [`docs/I18N.md`](docs/I18N.md) |
| check the security model | [`SECURITY.md`](SECURITY.md) |
| see what changed, and when | [`CHANGELOG.md`](CHANGELOG.md) |
| see what is missing, and what it costs | [`ROADMAP.md`](ROADMAP.md) |
| run the tests | [`docs/TESTING.md`](docs/TESTING.md) |

---

## See it

<table>
  <tr>
    <td><img src="docs/screenshots/03-files.png" alt="Files with tree navigation and preview" width="430"></td>
    <td><img src="docs/screenshots/05-time-travel.png" alt="Time travel over diff snapshots" width="430"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-terminal.png" alt="The terminal writing to the same tree the explorer reads" width="430"></td>
    <td><img src="docs/screenshots/07-light-paper.png" alt="Paper theme pack in light mode" width="430"></td>
  </tr>
</table>

Screenshots come from the production build. Regenerate them with
`npm run build && npm run docs:shots`.

---

## Why it is different

- **Intent before chrome.** `Ctrl/Cmd + K` reaches every module, file, theme,
  mode and shell command. The bar ranks fuzzy matches and parses verbs.
- **One stage, contextual instruments.** Modules are full-surface layers; the
  inspector changes with the active module instead of floating around.
- **Live pipes.** Modules expose typed ports. Connect Notes to Terminal and the
  terminal mirrors the note as you type — synchronously, through the kernel.
- **Time is an axis, not a dialog.** A permanent rail above the intent console is
  the workspace timeline: drag it and the stage *is* an earlier moment. Fork and
  you keep both timelines, switchable, sharing history by pointer.
- **Recipes, and flows.** A chain (source → operators → sink) can be saved as a
  named tool and run tomorrow from the intent bar. Mark it **live** and it runs
  on every publish with its target module closed, showing its output in the dock
  — the desktop stops being "apps you open" and becomes "flows you switched on".
- **Two voices, one rule.** Prose is set in the text face at a reading size;
  data — paths, counts, output — in mono, smaller. Headings, ledes and notes
  share one scale, so the interface stops sounding like a terminal.
- **A platform, not a program.** A module is one `.js` file with a manifest; it
  declares what it may touch (`fs:read /notes/**`) and receives exactly that.
  Install from the panel, see the grant first, revoke in one click.
- **Lenses.** A query pinned to the stage: `lens tag:#oggi state:open` keeps that
  answer in view and refreshes it when the workspace changes — no module opened.
- **A stage that splits.** `split <module>` puts a second module beside the
  active one, both live; drag a file from the tree onto the rail and it opens
  there with that path.
- **Co-editing, honestly.** While you type, an edit saved in another window is
  merged into the editor instead of clobbering it; a real conflict is shown with
  a choice, never resolved silently.
- **The multiverse.** Compare two timelines and adopt what the other one has,
  file by file. Nothing is deleted; nothing is written without asking.
- **Real programs.** A module can be WebAssembly: the host owns its memory, so
  the quota is enforced by the runtime (a grow past it is a trap), every write
  goes through the same capability check, and a module that never returns is
  killed by the worker watchdog.
- **Ask, don't browse.** `tag:#oggi state:open since:7d` in the intent bar is a
  query over the whole workspace, answered by an incremental index — the same
  engine that will make views and pipe sources.
- **Every write has an owner, and a lineage.** `why` lists every change with its
  cause and the chain that produced it: this line ← the rule ← the save that
  fired it. A rule can be isolated from the chain it appears in, without touching
  what it already wrote.
- **Rules you can audit before trusting.** `whatif` replays the whole timeline
  through a rule and reports what it *would* have done — matches, writes, and the
  same write repeated forty times. No other automation can answer that, because
  no other automation keeps the state history.
- **Rules that cannot run wild.** Automation writes are checked against
  `/system/capabilities.json`; an actor with no entry is refused, not trusted.
- **An editor that holds a real file.** Markdown highlighting drawn behind a
  native textarea, find-in-note, and above 300k characters the editor stops
  holding the document and holds a *window* of it: a 2 MB note types at ~16 ms
  per keystroke instead of ~390 ms.
- **Rules, not macros.** `when a file under /notes changes and its text contains
  #oggi then append "- {text}" to /notes/Oggi.md`. Small predicates, small
  bounded actions, stored in the workspace — the step from dataflow to decisions.
- **One digest.** Every `- [ ]` in the workspace, in one list, ticked in place.
  A tick is a normal file write — which means it lands on disk when the folder is
  mounted, and in the timeline like any other edit.
- **Markup goes through one sink.** `el({ html })` and the note preview are
  parsed in an inert document, filtered against tag/attribute allowlists and
  given safe link schemes. No `innerHTML` in the render path; a note cannot
  become executable markup.
- **Installable and offline.** A hand-written service worker precaches the shell
  and keeps hashed chunks fresh; add it to your dock or home screen and it boots
  with the network unplugged.
- **A workspace built for what you do.** `preset` opens four workspaces — security
  notebook, research desk, operations runbook, course — as *content*, not code:
  files you can read, one or two pinned queries, and a rule that only reports.
  Each card lists the paths it writes and what it assumes before anything is
  written, and a second apply never overwrites what you wrote. See
  [`docs/PRESETS.md`](docs/PRESETS.md).
- **The query language teaches itself.** The blank intent bar offers chips —
  *Open tasks*, *With links*, *Last 7 days* — that write real syntax
  (`state:open`, `has:link`, `since:7d`) into the bar instead of running behind a
  button. You learn the grammar by editing what the chip typed.
- **It remembers better than you do.** A fragment you deleted is still findable —
  the bar says *In the past*, with the day it existed, and *Bring it back* writes
  a copy (never an overwrite). `impact /notes/x.md` says what depends on a path
  before you delete it, `#watch state:open` in any note pins a live lens that
  leaves when the line does, and the desk plus the caret come back where you left
  them. See [`docs/SENSES.md`](docs/SENSES.md).
- **Bilingual is not "English plus flags".** A language in the picker is
  *complete*: every string the interface asks for has an entry, placeholders are
  identical to the source and plurals use the categories the language actually has
  (`Intl.PluralRules`, so Polish gets four and Japanese one). `npm run i18n:audit`
  prints the table and fails the build otherwise. See
  [`docs/I18N.md`](docs/I18N.md).
- **The machine is present, without performing.** After an action the console
  says what the kernel just did (*3 writes · 1 rule fired*) — a count of events,
  never a mood. And the empty intent bar occasionally offers one line:
  *Continue · Open files*, because that is what this hour usually means. It stays
  quiet for ten minutes after you last did it, and it is silent until it has
  happened twice.
- **Real files, not a sandbox.** Import text files straight from a folder and
  save a note back to disk with the File System Access API — with a file input
  and a download where the API does not exist.
- **Linked sessions.** Open a second window and it is the *same machine*: the
  filesystem and settings mirror over `BroadcastChannel` — no server, no account,
  no socket. Each window keeps its own desktop, though: modules and focus stay
  personal, because two cursors on one stage is a bug, not a feature.
- **Adaptive modes.** Deep work, Command / Lab and Canvas reconfigure density,
  visible rails and navigation priority with a GPU-friendly transition.
- **Instruments, not demos.** Monitor counts every bus channel, ranks them, can
  pause the stream and export a session report. Lab is the extension reference
  *and* an operator bench: it runs the same chain parser the pipeboard uses, so
  you can test `grep:todo | first:3` before wiring it.
- **A real extension contract.** A module is a mount function, optional ports and
  optional commands. The kernel never needs editing.

---

## Quick start

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm test` | 419 unit tests (kernel, VFS, pipes and operators, history, links, merge, mount, disk, store, crypto, bundles, identity, counters, SDK, themes, markdown, fuzzy, WCAG contrast) |
| `npm run typecheck` | `tsc --noEmit` over `src` and `tests` |
| `npm run build` | Typecheck + production bundle in `dist/` |
| `npm run budget` | Gzip budget gate over `dist/assets` |
| `npm run test:e2e` | 100 Playwright tests on Chromium + Firefox against the production build |
| `npm run test:e2e:all` | The same suite on Chromium, Firefox and WebKit (Linux CI) |
| `npm run test:e2e:ui` | Playwright interactive UI |
| `npm run verify` | The full local gate: typecheck + unit tests + build + budget |
| `npm run verify:all` | `verify` plus the browser suite |
| `npm run perf` | The performance contract: keystroke latency, frame time, scrubbing, boot (Chromium, one worker) |
| `npm run new:app <name>` | Scaffold a working module from `templates/app` |
| `npm run docs:shots` | Rebuild `docs/screenshots/*.png` and `demo.gif` from `dist/` |

First run seeds `/notes`, `/projects`, `/system` and `/data`. Everything is local;
state persists in `localStorage` and is flushed on `pagehide`.

---

## The workspace

### Modules

| Module | Purpose |
| --- | --- |
| **Notes** | Markdown editor + preview, autosave, rename/create/delete, VFS sync, selection output |
| **Files** | Tree and fuzzy search, directory listing, Markdown/JSON preview, create/rename/copy/move/delete |
| **Monitor** | Frame rate and frame time, event rate, process table, storage, heap, event stream, JSON frame output |
| **Terminal** | Real shell over the VFS: `ls cd cat write mkdir rm mv find tree stat open theme clear help`, `echo … > file` |
| **Settings** | Mode, theme, accent, density, motion, language, theme packs with hover preview, JSON export/import, guarded reset, live counters |
| **Lab** | The commented reference extension: ports, commands, VFS, halo, local state |

### Keyboard

| Keys | Action |
| --- | --- |
| `Cmd/Ctrl + K` | Focus the intent bar |
| `Alt + 1…7` | Open or focus a module |
| `Alt + M` | Cycle intent mode |
| `Alt + P` | Open the pipeboard |
| `Alt + T` | Open time travel |
| `Alt + ←/→` | Previous / next module |
| `Cmd/Ctrl + Shift + T` | Toggle light/dark |
| `Cmd/Ctrl + W` | Close the active module |
| `←/→ · ↵` | In a visible halo: choose and run an action (text fields keep their arrows) |
| `?` | Keymap |
| `Esc` | Dismiss results, halo or dialog |

Inside Notes: `Cmd/Ctrl + S` saves, `Cmd/Ctrl + Enter` toggles preview, `Delete` on a focused note asks for a second press before removing it.
Inside Files: `↑/↓` move, `→/←` expand/collapse, `Home/End` jump, `F2` rename inline, `Enter` opens a file in Notes.
Inside Terminal: `↑/↓` history, `Tab` completion.

The intent bar remembers the last six intents in a **Recent** group. Selecting
one recalls its text into the input instead of replaying it, so a command with
side effects (like `new note`) cannot fire twice by accident. An unmatched query
keeps its text and offers three safe fallbacks instead of an empty panel.

### Intent grammar

```text
open files                 launch or focus a module
new note Field log         create /notes/Field log.md
new folder drafts          create a directory
find welcome               fuzzy file search, opens Files
rename Field log           rename the selected filesystem node in place
run ls /notes              open Terminal and run a command
theme light                pin the light theme
mode deep                  switch workspace posture
open pipes                 open the routing board
open time travel           open the history timeline
```

---

## The core interactions

### 1. Live module piping

Open **Pipes** (`Alt+P`) and choose an output, then an input. Delivery is
synchronous through `kernel.bus`; the latest value is cached, so a fresh link
immediately receives current state.

Examples:

- Notes → **Note content** → Terminal → **Print stream**: mirrors edits live.
- Notes → **Selection** → Terminal → **Run command**: select `pwd`, it executes.
- Lab → **Lab channel** → any text input; Lab ingests text from other modules.
- Terminal → **Last result** → Notes → **Insert text**.
- Monitor → **Frame data** (JSON) → a JSON consumer.

**Operators.** A link is not just a wire: give it a chain and it rewrites what
crosses it, in the pipeboard's per-link field.

| Operator | Effect |
| --- | --- |
| `trim` `upper` `lower` | rewrite the whole text |
| `first:N` `last:N` | keep N lines from either end |
| `grep:text` / `drop:text` | keep / remove lines containing text, any case |
| `head:N` | cap the text at N characters |

`grep:todo | first:3 | upper` on Notes → Terminal means the terminal shows the
three top TODO lines, uppercased, and nothing else. An operator chain is parsed
whole: an invalid one is refused and the previous chain stays live. A filter that
matches nothing **drops the envelope** instead of delivering an empty string, and
the link records `— filtered —`.

Guards: kind mismatches are rejected, a module cannot pipe into itself, previews
are bounded to one line, chains are capped at 8 operators, and cascades stop
after 8 hops. Links close with their module and are intentionally session-only.

### 2. Workspace time travel

The timeline stores a baseline VFS snapshot plus a node-level diff for each
change (create/update/delete/move) and settings changes. Open **Time travel**
(`Alt+T`); click a state to restore it. Restoring flushes pending debounced
edits first. New edits after a restore discard the redo path; the timeline is
capped at 50 states.

### 3. Adaptive intent modes

| Mode | Posture |
| --- | --- |
| **Deep work** | No inspector, borderless stage, softer chrome, maximum concentration |
| **Command / Lab** | Every instrument visible: rail, inspector, intent bar |
| **Canvas** | Narrow rail, no inspector, oversized headline, canvas posture |

Switch from `Alt+M`, the header chip, `mode deep|command|canvas`, or Settings.
The transition animates opacity and scale only; reduced motion disables it.

### 4. Contextual action halo

Select text in the stage, or right-click a file. A compact toolbar appears at
the selection: **Copy**, **Save to VFS**, **Analyze** (words, chars, lines,
numbers, sum, average), **Find**, **Run in shell**. Notes computes the exact
caret rectangle with a hidden mirror, so the halo follows the selection after
scrolling. Modules can add their own actions through `ctx.halo`.

### 5. Linked sessions

Every tab runs its own kernel, which would otherwise mean two private desktops.
`kernel/link.ts` links them over `BroadcastChannel` and mirrors the **workspace**:
file writes, deletes, moves, new directories and settings changes. Type in Notes
in one window and the other one updates live — no server, no account, no socket,
and nothing leaves the machine.

What stays personal is the **desktop**: open modules and focus per window. Two
cursors fighting over one stage would be a bug, so the split is deliberate.

- Presence is a heartbeat (4 s) with a 12 s peer TTL; the header chip shows the
  peer count and turns accent-coloured when another window joins.
- Remotely applied changes are replayed with the link muted, so they never echo.
- Each session keeps its own timeline: you can undo a mirrored change locally.
- **Concurrent edits are merged, not overwritten.** Every write carries the
  ancestor the sender had before it, so the receiver can run a real three-way
  line merge. Disjoint edits merge silently; two edits to the same line keep
  both versions, wrapped in `<<<<<<< / ||||||| / ======= / >>>>>>>` markers, and
  raise a warning toast. Both windows compute the same merge from the same
  canonical order, so they converge on byte-identical text without asking a
  server who won.
- Ops are deduplicated per sender with a sequence number; an unknown feature
  (no `BroadcastChannel`, e.g. a locked-down webview) degrades to today's
  isolated behaviour and says so.

### 6. The disk is the disk

**Files → Open from disk** picks text files and copies them into the current
folder; **Save to disk** writes the selected file to a path you choose. Both use
the File System Access API when the browser has it, and the honest fallback when
it does not: an `<input type=file>` for reading, a download for writing. Files
over 1 MB are refused by name instead of freezing the editor, and a second
`notes.md` becomes `notes 2.md` — an import never overwrites.

Nothing is uploaded. The picker is the browser's, the write is the browser's, and
the bytes only ever live in your VFS and the folder you chose.

### 7. A folder that is really your folder

**Files → Mount a folder** asks for a directory and mirrors it under
`/mnt/<name>`; from then on a write in the workspace is a write on disk
(debounced, with deletes and moves mirrored too). The mount button doubles as a
sync: read the folder again and reconcile what changed outside the browser. The
handle is stored in IndexedDB, so the mount survives a reload — the browser
still asks for permission again, and the app says so instead of pretending.

Guards are stated, not implied: text files only, ≤ 400 files, depth ≤ 6, 1 MB
per file; `node_modules`, `.git`, build output and dotfiles are skipped, and a
truncated mirror tells you it was truncated.

### 8. Where the workspace lives, and what it costs to read it

The kernel still sees a synchronous key/value store, but the payload now lives
in IndexedDB — a real quota instead of 5 MB — with the old `localStorage`
location kept as a mirror below 2 MB, written first and therefore the fresher
copy if a reload lands mid-save. Saves go through the Web Locks API, so two tabs
cannot interleave one.

`Encrypt the workspace at rest` (intent bar) turns on AES-GCM with a
PBKDF2-stretched passphrase: fresh salt and IV per save, nothing stored. The
gate runs before the kernel exists, retries a wrong passphrase three times, and
if you cancel it starts an empty session that never writes — the ciphertext is
never replaced by an empty workspace.

### 9. Sharing that can be checked

`Share this workspace…` exports a bundle: the workspace, who made it,
when, the file counts, the labels of recent changes, and a SHA-256 digest over a
key-sorted canonical form. `Open a shared workspace…` verifies the digest before
trusting anything, reports the origin and the counts, and only replaces your
workspace if you run the command again within 30 seconds. A truncated download
or a hand-edited file is refused with a reason.

### 10. One list of everything to do

**Digest** exists for a sentence you cannot say on a normal desktop: *show me
every task in the workspace, live, and let me tick them from here*.

It scans for `- [ ]` / `- [x]` (bullets and numbered lists) across every file,
groups the results by path, and gives each one a checkbox. A tick rewrites **that
line of that file** — marker only, byte-for-byte elsewhere — through the normal
VFS, so:

- the open Notes window, the Files tree and the timeline all see a real edit;
- if the folder is mounted, the change reaches the disk through the same
  write-through as any other save (tested end to end);
- `Digest: collect text` or a pipe into its `pattern` port changes what it
  collects, and `selection` publishes the file whose task you last touched.

Prose that merely mentions a word is listed but not tickable: a digest that
silently rewrote prose would be a bug with a nice UI.

### 11. Flows: a recipe that runs without an app

Mark a recipe live and the kernel taps every publish on its source, applies the
chain and reports the result. No link, no target module, no window: the **flows
dock** in the corner is the whole surface, and it updates one row in place as
the source changes.

That is the difference between a tool and a feature: `notes::out::note |
grep:- [ ] | first:3` ticking along while you write is not an app you launched —
it is a rule the machine is following. The dock lists what is on, what it last
produced, and a stop button; live recipes are stored in the workspace, so they
survive a reload.

The runner itself lives in `kernel/live.ts` and loads after boot: a flow is
something you switch on, not boot work.

### 12. The editor, and what a window buys

Notes is a native `<textarea>` with a highlighting layer behind it: the caret,
the selection, native undo and the screen-reader text stay the browser's, while
a `<pre>` painted with the same font, padding and line-height shows the colours.
The text is escaped before any tag is added, and the same allowlist that guards
every markup sink checks the result.

The interesting part is size. A textarea holding 2 MB costs ~390 ms per
keystroke — the browser re-synchronises and re-lays-out the whole value, and no
listener can fix that. So above 300k characters **the textarea stops holding the
document**: it holds a 60k-character *window*, and edits are spliced back by
offset (`shared/window.ts`, pure and unit-tested). The window slides only when
the caret approaches an edge, because a window that moves on every keystroke
makes the text jump under the cursor.

| | 2 MB note, worst keystroke |
| --- | --- |
| plain textarea | 390 ms |
| windowed | **16 ms** (Chromium), 53 ms (WebKit headless) |

Find searches the whole document and moves the window to the match. Preview of a
large note renders its first 300k characters and says so, instead of freezing the
tab. Autosave waits 1.2s instead of 450 ms, and the pipe publishes on a longer
debounce, because a two-megabyte string through the bus per pause is a second
freeze pretending to be a feature.

### 13. Asking the workspace a question

```
tag:#oggi state:open since:7d        # what is left, from the last week
path:/projects/** has:link           # everything that points somewhere
text:"contratto" since:2026-01-01    # everything that mentions it this year
```

The intent bar understands fields, not just words: `tag:`, `path:`, `state:`,
`since:`, `has:`, `text:`. Each file is indexed once — tags, open and closed
tasks, links, modification time — and the index grows in 8 ms idle slices, so it
never competes with the first paint. A change re-indexes exactly one path, after
a 500 ms debounce.

Fuzzy words still work: the query provider only takes over when a field or a
`#tag` appears, so the ordinary "open files" reflex is untouched.

### 14. Every write has an owner — and a lineage

`why` no longer shows a line; it shows a chain. A write made by a rule points at
the change that fired it, and that change points at whoever wrote before it, up
to four levels. The chain is a breadcrumb under the row:

```
rule · Collect · /notes/Oggi.md
  ← you · /notes/Tetto.md
```

`isolate` disables the rule that caused it — the rule stops, the files it already
wrote stay — because removing history is not a feature. A rule may also trigger
another rule: that is how one automation chains into the next, and the chain
limit (3) plus the action budget are what keep a two-rule ping-pong from becoming
a machine that eats itself.

### 15. Who changed it: the cause of every write

`why` (or `why /notes/Tetto.md`) lists the recent writes with their cause. The
kernel carries a cause with every mutation — `user`, `rule:<name>`,
`link` (another session), `recipe:<name>`, `import`, `module:<id>` — because all
writes go through one place, and the cause is a stack, not a heuristic.

That is the answer to a question no desktop answers at the app level: not *what*
changed, but **who** changed it. When a note gains a line you did not write, the
panel says `rule · Oggi`, and the rule's name is one click from its definition.

### 16. Capabilities: automation with a leash

`/system/capabilities.json` maps actors to the paths they may write:

```json
{ "allow": { "rule:Oggi": ["/notes/**"], "rule:Triage": ["/notes/**", "/projects/**"] },
  "openByDefault": false }
```

A rule that reaches outside its surface is refused and *says so*, and nothing is
written — tested both ways (allowed inside, blocked outside). `openByDefault` is
on until you turn it off, because a policy that silently denies everything on
first run would be worse than a policy you can read. Modules still use the
kernel's filesystem directly; the guarded per-module facade is the next step, and
the README says so instead of implying otherwise.

### 17. The bridge: the one part that leaves the tab

`bridge/aether-bridge.mjs` is a zero-dependency daemon on `127.0.0.1` that runs
the commands *you* allowed, and nothing else:

- binds loopback only, needs a bearer token from `~/.aether/bridge-token` (0600);
- **empty allowlist = nothing runs**; prefixes are literal strings, not regexes;
- one command, no chaining: `;`, `&&`, `|`, `$()`, backticks and redirections are
  refused, because a prefix match must not smuggle a second program;
- 20 s timeout, 1 MB output cap, CORS only for `localhost` origins.

Pair it with `bridge <token>` in the intent bar, then `!git status` in the
terminal runs on the real machine and prints the real output. It is the one place
where this system touches the computer instead of a browser tab, and it is
deliberately the hardest thing to switch on.

### 18. Rules: the step from dataflow to decisions

A flow moves data; a rule decides. A rule is a trigger (`on`, optional path
pattern, optional text, optional change kind), one to four actions (`append`,
`write`, `notify`, `run-recipe`) and a cooldown. It lives in
`/system/rules.json`, so it is workspace data: exported, bundled, versioned in
the timeline.

```
when  on fs:change · path /notes/** · contains #oggi
then  append "- {text}" to /notes/Oggi.md
```

Three brakes, because a rule that fires on its own write is a machine that eats
itself: the runner never treats an action's own write as input, a per-rule
cooldown (250 ms–60 s) silences repeats, and a chain depth of three plus a
sixty-actions-per-minute budget stops a runaway with a message instead of a
hang. `{path}`, `{text}`, `{app}`, `{value}` and `{time}` are substituted; nothing
is evaluated, so a rule can produce text but never execute it.

The evaluation primitives live in `kernel/rule-engine.ts`, loaded by the runner
after boot; the rule book itself is kernel state, like recipes.

### 19. Retroactive rules: verdict, then adoption

`whatif` answers what a rule *would* have done. The next click writes that answer
— into a **new branch**, one write per past match, skipping any line that is
already there. The main branch is untouched, so the decision stays reversible and
comparable:

> forty tasks you never collected, collected once, without the duplicates that
> made you distrust the automation in the first place.

The backfill is attributed in `why` as `rule · <name> (backfill)`, respects the
same capabilities as a live rule, commits pending edits before planning (so the
last few seconds of work are not lost to the fork), and refuses with one clear
reason when there is nothing to do.


Every automation system asks you to believe. This one can answer, because the
timeline already holds the changes and a rule is a deterministic predicate:

```
whatif Oggi
```

| States replayed | File changes | Would match | Would write | Duplicates |
| --- | --- | --- | --- | --- |
| 34 | 61 | 9 | 9 | 4 |

The replay walks the patches the timeline already stores, resolves each changed
node's path, and runs the rule's condition over the text as it was *then*. The
report names the damage nobody thinks about: an append that would have landed the
same line four times. Nothing is written — the panel is the verdict, and the
enable button is one click away.

`shared/history.changes()` is the whole trick: the same diff-based snapshots that
make time travel cheap also make the past auditable.

### 20. The time axis

The timeline is not a dialog you open; a dialog is a place you go, and going
somewhere costs a context switch. It is an 18px rail between the stage and the
intent console:

- **Drag it** (or `Home`/`End`/arrows) and the workspace *becomes* that moment.
  States are materialised once and cached, so a drag is a pointer move plus one
  restore — measured at 17 ms p95 frame time over 73 frames while scrubbing.
- **Fork** copies the patch list up to the cursor and shares the base snapshot:
  branching costs a pointer, not a workspace. Both timelines stay alive, each
  with its own states, and switching hydrates the filesystem to that branch.
- The rail reports the live distance: `3 node(s) differ` is the diff between
  where you are and where you are looking.

### 21. Recipes, not macros

A link is a wire; a recipe is a **tool**. Connect two ports, give the chain its
operators, press save: the composition lands in `/system/recipes.json`, which
means it travels with the workspace, exports in a bundle, and appears in the
timeline like any other state. `recipe <name>` from the intent bar wires and
applies it — no app to open, no settings to re-find.

### 22. Installable, offline, intent-aware

`public/sw.js` is a hand-written worker with no build plugin: the shell is
precached at install, hashed chunks are cached stale-while-revalidate, and a
navigation falls back to the cached shell when the network is gone. The manifest
ships real icons (192, 512, maskable, apple-touch), standalone display and two
shortcuts — `/?intent=new%20note` and `/?intent=open%20files` — which run that
intent once the kernel is up.

### Installing it

**From inside the app**: `Ctrl/Cmd+K` → `install` → Enter. On Chromium the browser's
own install prompt opens; on browsers without `beforeinstallprompt` (Safari, Firefox
desktop) the command says where the menu is instead of pretending it can.

| Where | How |
| --- | --- |
| **Chrome / Edge / Brave (desktop)** | install icon in the address bar, or **⋮ → Apps → Install this site as an app** |
| **Android (Chrome, Firefox, Edge)** | **⋮ → Add to Home screen / Install** |
| **iPhone / iPad (Safari)** | **Share → Add to Home Screen** (iOS installs PWAs only from Safari) |
| **Firefox desktop** | no PWA install; it opens as a tab and still works offline after the first load |

What you get is the same code with a real window and no browser chrome: the service
worker precaches the shell, so it boots without a network. The workspace is per
browser profile — installing does not move your notes.

Tests block service workers by default and opt in only for the offline spec, so no
test inherits a cache.

---

## Architecture

```text
src/
├── kernel/                 domain, no DOM
│   ├── event-bus.ts        typed synchronous bus + tap for telemetry
│   ├── events.ts           kernel event map
│   ├── vfs.ts              tree filesystem, snapshots, fuzzy search
│   ├── processes.ts        lifecycle, active module
│   ├── intents.ts          command registry + fuzzy ranking + providers
│   ├── pipes.ts            typed ports, links, cache, cascade guard
│   ├── history.ts          diff snapshots, restore, branching
│   ├── link.ts             linked sessions: BroadcastChannel mirror + presence
│   ├── digest.ts           workspace task scan + in-place toggle
│   ├── query.ts            query parser + incremental workspace index
│   ├── audit.ts            every write with its cause and its parent cause
│   ├── capabilities.ts     who may write where
│   ├── retro.ts            dry-run a rule over the timeline
│   ├── lenses.ts           queries pinned to the stage
│   ├── multiverse.ts       diff and adoption between branches
│   ├── blobs.ts            content-addressed bytes: images, PDFs, archives
│   ├── wasm-module.ts      WebAssembly ABI with a host-owned memory quota
│   ├── modules.ts          installed modules: parse, registry, enable/revoke
│   ├── module-caps.ts      the human grant summary and the checks
│   ├── merge.ts            three-way line merge: ancestors, markers, convergence
│   └── pipe-ops.ts         the operator language a link can run
│   ├── persistence.ts      envelope version, schema migration
│   ├── shortcuts.ts        combo parsing, input guards
│   ├── apps.ts             module contract + lazy loader
│   ├── seed.ts             initial workspace content
│   └── kernel.ts           composition root, built-ins, persistence
├── shell/                  presentation, no domain truth
│   ├── shell.ts            orchestrator: kernel wiring, trace, rail, inspector
│   ├── chrome.ts           masthead, rail, stage frame, context rail
│   ├── stage.ts            module layers, AppContext, teardown
│   ├── appearance.ts       theme, accent, density, mode application
│   ├── session.ts          clock and session counters
│   ├── commands.ts         global keymap + shell intent registry
│   ├── css/               one stylesheet per surface, imported in order
│   ├── command-bar.ts      ranked results, recents, fallbacks
│   ├── recents.ts          persisted intent memory
│   ├── pipeboard.ts        visual routing board
│   ├── timeline.ts         time-travel dialog
│   ├── halo.ts             contextual action toolbar
│   ├── overlays.ts     lazy entries for the three dialogs
│   ├── help-dialog.ts      native dialog keymap
│   └── toasts.ts           notification stack
├── design/
│   ├── tokens.css          colour, type, space, radius, motion
│   ├── base.css            reset, primitives, focus, fallbacks
│   ├── theme.ts            theme-pack registry and CSS-variable application
│   ├── platform.ts         dialog + clipboard fallbacks
│   ├── dom.ts              el/clear/setText/setIcon/highlight
│   ├── disk.ts             File System Access API + input/download fallback
│   ├── pwa.ts              install prompt, standalone check, worker registration
│   ├── icons.ts            inline 24px stroke icons
│   └── selection.ts        textarea caret geometry
├── apps/
│   ├── notes/ files/ monitor/ terminal/ settings/ lab/ digest/
│   └── registry.ts         one lazy entry per module
├── sdk/index.ts            defineApp, defineCommand, defineTheme
├── shared/                 pure types, utilities, fuzzy, markdown, storage
│   └── disk.ts             import names, text detection, collision-free naming
├── public/                 manifest, service worker, icons (served as-is)
└── bridge/                 the loopback daemon: allowlisted commands only
```

Rules:

1. The kernel never imports the shell or DOM.
2. Modules never import other modules; they communicate through pipes/events.
3. Tokens, not component colours. `design/tokens.css` is the only raw palette.
4. One module visible at a time; state lives in the module or the kernel, never
   in a global UI store.

---

## Build a module in a few minutes

### Option A — scaffold

```bash
npm run new:app weather
# copy the printed entry into src/apps/registry.ts
npm run dev
```

The generated module is fully working: local state, a command, an output pipe,
an input pipe, and a counter.

### Option B — write it

```ts
// src/apps/weather/index.ts
import type { AppContext, AppModule } from "@/sdk";
import "./weather.css";

function mount(ctx: AppContext): () => void {
  const out = ctx.pipes.output({
    id: "temperature",
    name: "Temperature",
    kind: "number",
  });

  const value = document.createElement("strong");
  value.textContent = "21°";
  const button = document.createElement("button");
  button.className = "btn";
  button.textContent = "Publish 21°";
  button.addEventListener("click", () => out(21));

  ctx.root.append(value, button);
  ctx.setTitle("Weather");
  ctx.setWidgets([{ id: "temp", label: "Temperature", value: "21°" }]);

  const stopInput = ctx.pipes.input(
    { id: "city", name: "City", kind: "text" },
    (envelope) => ctx.notify(`Weather for ${String(envelope.value)}`, "info"),
  );

  ctx.commands.register({
    id: "publish",
    title: "Weather: publish 21°",
    run: () => out(21),
  });

  return () => {
    stopInput();
    value.remove();
    button.remove();
  };
}

export const module: AppModule = { mount };

// src/apps/registry.ts
export const APP_DEFINITIONS = [
  // ...
  defineApp({
    id: "weather",
    name: "Weather",
    tagline: "Publish a temperature",
    glyph: "spark",
    keywords: ["forecast"],
    load: () => import("@/apps/weather").then((m) => m.module),
  }),
];
```

That is the whole contract. The shell derives:

- the rail entry and `Alt+N` shortcut,
- `Open Weather` in the intent bar,
- pipe discovery from the declared ports,
- lifecycle and cleanup,
- accessibility labels and focus handling.

### AppContext

| Member | Contract |
| --- | --- |
| `kernel` | read-only kernel: events, VFS, pipes, history, settings |
| `root` | the module's own surface; the shell never touches its internals |
| `params` / `onParams` | launch parameters and later navigation |
| `signal` | aborted on close; tie fetches/listeners to it |
| `setTitle`, `setWidgets` | only the shell parts the module owns |
| `pipes.output/input` | typed ports, cached last value |
| `commands.register` | namespaced intent command, auto-disposed |
| `halo.show/hide` | anchored contextual toolbar |
| `notify` | toast with `info/success/warn/error` |
| `isActive`, `onVisibility` | pause expensive work when backgrounded |

A disposer returned from `commands.register` is optional; the shell disposes all
module commands when the layer closes. The same is true for pipe inputs.

### Add a command

```ts
ctx.commands.register({
  id: "refresh",
  title: "Weather: refresh",
  prefix: "weather",
  detail: "weather <city> fetches a city",
  keywords: ["forecast", "update"],
  run: async (arg) => {
    const city = arg.trim() || "local";
    ctx.notify(`Refreshing ${city}…`, "info");
  },
});
```

`id` is namespaced as `module:<app>:<id>`, so collisions are impossible. Do not
put a colour or px value in a module: use the tokens.

---

## Themes and tokens

`src/design/tokens.css` defines type, space, geometry, motion and the default
palette. A **theme pack** is a small neutral overlay in
`src/design/theme.ts`:

```ts
export const THEME_PACKS: ThemePack[] = [
  {
    id: "ocean",
    label: "Ocean",
    description: "Cool surfaces for night work",
    dark: { "--bg": "#071014", "--surface": "#0d171c", "--ink": "#eaf2f5" },
    light: { "--bg": "#f2f7f8", "--surface": "#ffffff", "--ink": "#0a1418" },
  },
];
```

Rules:

- Only the public `THEME_TOKEN_KEYS` are accepted; `defineTheme` rejects others.
- Packs change neutrals only. Accents and semantic colours remain token-driven
  so contrast rules stay intact.
- Selecting a pack applies CSS custom properties and persists locally; the shell
  re-applies it on theme changes and boot.
- To add a pack, append to `THEME_PACKS`. No kernel, shell or module change.

See [`docs/THEMES.md`](docs/THEMES.md) for a worked example and contrast notes.

---

## Languages

The interface ships in English and Italian. Settings → Lingua offers
**Automatic** (follows the browser), **English** and **Italiano**. The choice
lives in `aether.locale.v1`; switching it reloads the workspace once, because
labels are built at boot. Notes, files, theme, mode and session survive the
reload.

How it works:

- `t("English source", { params })` translates by English source string. A
  missing entry falls back to the source, so a partial translation never breaks
  the UI.
- Dictionaries live in `src/locales/<id>.ts` and are **lazy chunks**: the entry
  bundle stays small, and a locale is fetched only when it is resolved.
- Intent aliases are localised too: `apri files`, `nuova nota Field log`,
  `modalità tavolo` and `tema chiaro` work like their English counterparts.
- Clickable and assistive labels, dialogs, toasts, the terminal transcript and
  relative dates are all translated; app names too (`Impostazioni`, `Terminale`).

Adding a language:

1. Add the id to `LocaleId` and `LOCALE_OPTIONS` in `src/shared/i18n.ts`.
2. Copy `src/locales/it.ts` to `src/locales/<id>.ts` and translate the values.
3. Add a `case` for the new id in `loadTranslations()` (one dynamic import).
4. Add the language's intents aliases where they belong (`prefixAliases`,
   `titleAliases`, `keywords`).
5. Run `npm test`; the coverage test fails on missing or mismatched
   placeholders.

---

## Performance and compatibility

- **Zero runtime dependencies.** Vite and Vitest are dev-only.
- **Lazy modules.** Each app is a dynamic import with its own CSS chunk. Boot is
  the shell plus the active module.
- **No global re-render.** Modules own their DOM; the shell updates specific text
  nodes. The clock is one 15 s interval; session counters update only on change.
- **Compositor-only motion.** `transform` and `opacity`, one easing curve, tokens
  for durations. `prefers-reduced-motion` and the user override zero them.
- **No `backdrop-filter`,** no nested blur, no permanent `will-change`.
- **Containment.** Stage layers use `contain: layout paint style`.
- **Background discipline.** Monitor stops its rAF loop when hidden; Terminal
  stops its clock; terminal output is capped at 360 lines; history at 50 states;
  pipe previews are bounded.
- **Budget gate.** `npm run budget` fails CI when a gzip size crosses the contract:
  entry JS 52 KB, entry CSS 14 KB, each module 14 KB JS / 10 KB CSS, code total
  250 KB, dictionaries 200 KB (and each language chunk 24 KB), CSS total 60 KB.
  Every number lives in `scripts/check-budget.mjs` with the reason it was raised.

Current production output (gzip), as printed by that gate: shell **50.9 KB JS +
7.9 KB CSS**, all code chunks together **135.0 KB JS + 23.5 KB CSS**, dictionaries
**139.6 KB** across eight languages — of which a visitor downloads exactly one.

Fallbacks:

- `<dialog>.showModal` missing → `design/platform.ts` opens a fixed, focus-trapped
  overlay with Esc, Tab wrapping, backdrop click and scroll lock.
- Async clipboard denied/missing → legacy `execCommand("copy")` with a hidden
  helper, and an honest toast if both fail.
- Build targets ES2019 output and Safari 14.1+ / Chrome 80+ / Firefox 78+.
  Unknown CSS features (`color-mix`, `:focus-visible`) degrade gracefully.
- Imported fonts are optional; the stack falls back to system UI and mono fonts.

---

## Files beyond text

The mirror holds text; the tree shows everything. A mounted folder lists its
images, PDFs and archives next to the notes — **read-only**, at their real size,
previewed straight from the folder handle (`<img>`, `<iframe>`) without ever
entering the text filesystem or being written back. What the mirror already holds
is never listed twice, and what it cannot hold is never touched.

## Modules: the platform

A module is a single file with a header, installed from `modules` in the intent
bar:

```js
/* aether-module: { "id": "kanban", "name": "Kanban",
     "capabilities": { "fsRead": ["/notes/**"], "fsWrite": ["/notes/**"] } } */
export default { mount(ctx) { /* ctx.kernel.fs is filtered by that grant */ } };
```

The kernel hands it a **filtered filesystem** and nothing else: no event bus, no
history, no recipes, no audit. A write outside the grant throws inside the
module's own panel, and the workspace is untouched. The panel shows the exact
capabilities *before* the file is written, and revoking is one click.

There is a test for the hostile case (`tests/e2e/modules.spec.ts`): a module that
tries to write outside its grant mounts, throws, and leaves the filesystem
unchanged. Contract and limits: [`docs/MODULES.md`](docs/MODULES.md).

## The first minute

A fresh profile gets **two ways in** and nothing else: mount a folder you already
have — mirrored **read-only**, your disk untouched until you switch it — or start
from the sample workspace whose welcome note teaches the four gestures by asking
you to type them. No tour, no wizard, no account.

[`docs/ONBOARDING.md`](docs/ONBOARDING.md) is that page for a human, and
[`SECURITY.md`](SECURITY.md) says plainly what is enforced, what is not, and what
the system cannot protect.

## Verification

```bash
npm run verify       # typecheck + unit tests + build + budget
npm run test:e2e     # browser suite against the production build
npm run verify:all   # both
```

The first E2E run needs a browser binary:

```bash
npx playwright install chromium
```

`verify` runs:

1. `tsc --noEmit` — strict, `noUncheckedIndexedAccess`, no unused symbols.
2. `vitest run` — 419 unit tests across event bus, VFS, pipes and their
   operators, history, linked sessions and their three-way merge, folder-mount
   rules, disk import, the IndexedDB store, at-rest encryption, bundle digests,
   device identity, recipes and their live runner, rules and their runner, the
   digest scanner, event tallies, kernel,
   persistence and migrations,
   markdown,
   fuzzy matching, SDK contracts, theme packs, WCAG contrast and stress sizes
   (1 MB note, 1,000 files, 50 states).
3. `vite build` — production chunks.
4. `node scripts/check-budget.mjs` — three questions, three numbers: the **hot
   path** (`entryJs`: what must parse before anything is on screen, 52 KB gzip),
   **code hygiene** (`totalJs`: every code chunk that exists, 250 KB) and the
   **dictionaries** (`totalLocaleJs`: 200 KB, with each language chunk capped at
   24 KB). Counting languages inside the code budget conflated two questions and
   answered neither; lazy chunks are not latency, and treating them as such was a
   brake on capability with no user-visible gain — a desktop OS ships gigabytes and
   feels instant because its hot path is small.

`npm run perf` is the performance contract, and it fails the build like any other
gate:

| Measurement | Threshold (p95) | Today |
| --- | --- | --- |
| Intent-bar keystroke → paint | < 60 ms | ~29 ms |
| Frame time under interaction | < 40 ms | ~34 ms |
| Frame time while scrubbing the timeline | < 40 ms | ~18 ms |
| Boot to a usable shell (in-page measure) | < 2500 ms | ~60 ms |
| Long-task time during interaction | < 400 ms | 0 ms |

The gate runs on Chromium, in its own Playwright project with a single worker:
latency measured next to three browser engines measures the runner, not the
interface. WebKit is
run for correctness, not for this contract: the same code reports ~4x the frame
time there on Linux, which says more about the build than about the interface.

`test:e2e` starts `vite preview` itself (IPv4, port 4173) and runs 100 Playwright
specs on Chromium and Firefox. `test:e2e:all` adds WebKit; it needs the host
libraries installed by `npx playwright install --with-deps` (the Ubuntu CI does
this automatically).

| Spec | Asserts |
| --- | --- |
| `boot` | instant single-module boot, lazy chunks, persisted module + note |
| `modules` | all seven modules, one active layer, cleanup, terminal VFS commands |
| `pipes` | live Lab → Terminal delivery, link cleanup on module close |
| `timeline` | edit, restore, branch from the restored state |
| `modes-halo` | three modes, inspector visibility, caret halo, analyze, save, keyboard navigation |
| `themes` | pack + light mode persist across reload |
| `settings` | export → edit → import, refused malformed import, reset confirm, hover preview |
| `notes` | trash arms once, Delete key, next note opens, empty state |
| `files` | arrow/Home/End tree navigation, collapse, F2 rename, cancel, clash, Enter to Notes |
| `toasts` | a burst keeps the last three without blocking the page |
| `locale` | Italian reloads the shell, localised intents work, English restores |
| `command-bar` | recents across reload, recall vs replay, clear, no-match fallbacks |
| `persistence` | full quota toast without a crash, newer schema left untouched |
| `stress` | 5 open/close rounds leak nothing; 10,000 terminal lines stay capped |
| `responsive-fallback` | 390 px without overflow; dialog/clipboard fallbacks |
| `a11y` | axe-core on boot, intent bar, pipeboard, Settings and Lab |

Failures keep a trace, screenshot and error context under `test-results/`.

### Continuous integration

`.github/workflows/ci.yml` runs two stages on every push and pull request:

1. `verify` — typecheck, unit tests, build, gzip budget.
2. `e2e` — a matrix of Chromium, Firefox and WebKit on Ubuntu, each installing
   only its own browser, with failure artifacts uploaded for 7 days.

### Accessibility and contrast

- `axe-core` scans the boot workspace, intent bar, pipeboard, Settings and Lab
  with the WCAG 2.0/2.1 A+AA rules; any violation fails the suite.
- `tests/contrast.test.ts` computes WCAG ratios directly from
  `design/tokens.css` and fails if any of the 4 theme packs × 2 appearances ×
  4 accents drops below 4.5:1 for body text or 7:1 for primary text.
- `src/design/contrast.ts` is dependency-free and can be reused by design tools.

---

## Releasing

A tag means three things: the changelog explains it, the gate was green, and the demo
runs that version. `node scripts/release.mjs <version> --dry-run` checks all three
without changing anything; the full rules are in [docs/RELEASING.md](docs/RELEASING.md).

## Deploy

`npm run build` writes a static site to `dist/`. There is no server and no
environment variable required at runtime.

**Codeberg Pages** — `npm run deploy:pages -- --push` publishes the demo. It builds
with `AETHER_BASE=/<repo>/`, merges the output into a `pages` branch of the same
repository, and **keeps the previous bundles**. Two decisions make a stale page boot
an older version instead of dying:

- the entry keeps a **stable name** (`assets/entry.js`; see `vite.config.ts`), so a
  cached page always finds an entry that exists;
- the branch **accumulates** hashed chunks instead of replacing them, so that entry
  still finds *its* chunks. The script warns above 6 MB; prune the oldest ones by
  hand when it does.

This is not tidiness, it is the fix for the black screen: the host serves
`index.html` with `max-age=60, stale-while-revalidate=3600`, so for up to an hour a
visitor can load a page that references a bundle a newer deploy removed.

**GitHub Pages** — not used here. The GitHub repository is a
[mirror](README.md#a-mirror-and-why): the demo lives on Codeberg Pages, and one
demo is enough to keep honest. If you want a second one, add a workflow that runs
`npm run build` with `AETHER_BASE=/<repo>/` and publishes `dist/`.

**Netlify / Cloudflare Pages** — build command `npm run build`, publish
directory `dist`, Node 22. Both work without extra configuration because the
build defaults to a root base.

**Custom domain or subpath** — set `AETHER_BASE=/my-subpath/` for the build when
the site does not live at the domain root.

---

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the module contract, the code
rules and the verification gates. Security reports go through
[`SECURITY.md`](SECURITY.md), not public issues.

---

## License

**AGPL-3.0-or-later.** Copyright (C) 2026 AETHER OS contributors.

You can use it, study it, change it, self-host it and build on it — privately,
commercially, free of charge. What you cannot do is take it, change it and keep
your version closed: if you distribute a fork, or run it as a network service for
other people, you have to publish your source under the same licence.

That is the whole trade, chosen on purpose: **used by everyone, closed by
nobody.** The full text is in [`LICENSE`](LICENSE); it is the Affero GPL, so a
company with a blanket policy against AGPL will refuse it on sight.

---

## Known limits

- One module visible at a time (intentional; this is not a window manager).
- Persistence is IndexedDB, with `localStorage` kept as a synchronous mirror
  below 2 MB (which is also where a full-quota error still comes from). Saves are
  serialised through the Web Locks API so two tabs cannot interleave one.
- Encryption at rest is opt-in: PBKDF2-SHA-256 (210k rounds) + AES-GCM, a fresh
  salt and IV per save, the passphrase never stored. It protects the bytes on
  disk; it cannot protect a machine where code runs in this origin while the
  workspace is unlocked. A forgotten passphrase means a lost workspace — the
  dialog says so before you set one.
- The stored envelope carries a `schema` number. Older payloads migrate on read; a payload from a newer schema is left untouched and saving pauses with a toast instead of being overwritten.
- A full `localStorage` quota is reported once, the workspace keeps running in memory, and saving resumes after `Export JSON` plus freeing space.
- Pipes are session-only by design; they close with their modules.
- Linked sessions mirror the workspace, not the desktop: modules and focus stay
  per window. Two windows on one origin also share the same `localStorage` key,
  so persistence is last-writer-wins; the live mirror converges the state, but a
  reload at the wrong instant can read a state that is one write behind.
- A mounted folder is mirrored, not virtualised: text files only, ≤ 400 files,
  depth ≤ 6, 1 MB per file, with `node_modules`, `.git`, build output and
  dotfiles skipped. Changes made by *other* programs appear on the next sync,
  not instantly.
- Sharing is an artifact, not a live session: a bundle carries the workspace
  plus origin, counts and a SHA-256 digest. Opening one verifies the digest and
  asks for a second run before replacing anything. There is no server, so two
  people cannot edit one workspace together.
- Conflict handling is a line merge, not a CRDT. It matches version control, not
  collaborative typing: two people editing the same paragraph produce markers to
  reconcile, and merges above 4,000 lines fall back to a whole-file conflict
  block rather than building a giant diff table.
- History covers VFS and settings, not process layout.
- The custom halo uses native selection events, so exotic IME edge cases are not
  covered.
