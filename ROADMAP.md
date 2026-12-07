# What is missing

An honest list, with the effort each item really costs. Ordered by what it
unlocks, not by what is fun to build.

## Done (for context)

Query language and index · audit of causes · capabilities · installable modules
(page and worker, with CPU isolation) · declarative surface protocol · rules with
`whatif` over the timeline · digest · pipes with operators · live flows ·
recipes · timeline scrubber with branches · mounts (read-only by default) with
two-way opt-in · encryption at rest · signed bundles · installable PWA · editor
with highlighting, find and windowed editing for large files · local bridge with
binary allowlist.

## Missing — and what each one costs

| # | Missing | Why it matters | Effort |
| --- | --- | --- | --- |
| 1 | **Module signatures** | a URL install is a trust decision; a digest everyone can verify makes it checkable | S–M |
| 2 | **Module catalogs / updates** | without updates, installs rot; without a catalog, discovery is word of mouth | M |
| 3 | **WASM modules** | real programs (parsing, indexing, conversion) sandboxed with the same capabilities | L |
| 4 | **Multi-cursor, drag & drop, split stage** | the pointer side of the desk is thin: one stage, one caret | M |
| 5 | **Images and PDFs** | files beyond text are previewed nowhere; mount skips them by design | M |
| 6 | **Multi-user / live co-editing** | today "sharing" is a signed artifact; co-editing needs a relay | XL |
| 7 | **Per-module memory quota** | a worker can still allocate until the tab dies; only the browser caps it | M |
| 8 | **Search ranking** | the index answers filters; it does not rank by relevance | S |
| 9 | **Typographic pass** | the interface speaks "tool" (mono everywhere); the system deserves its own voice | S |
| 10 | **Accessibility audit of the new surfaces** | the original six modules are covered; modules panel, flows, whatif are not | S |

## Deliberately not planned

Marketplace with accounts · telemetry · a general-purpose scripting language ·
window management of third-party apps · being the OS of the machine.

## Closed in this pass

Items 5 (images and PDFs, read-only preview from the mount handle) and 9 (the
typographic pass: prose and data voices, one scale, titles and micro labels).

Also closed, and not on the original list: **backfill into a branch** — a rule's
verdict applied to the past on a new branch, duplicates skipped, main untouched.

Closed after that: **languages as a contract** — a registry with native names,
BCP-47 tags and direction, plurals from `Intl.PluralRules`, and a gate that fails
the build when a registered language is one string short. English, Italian and
Spanish ship complete; the remaining wave list is in `docs/I18N.md`, and nothing
is offered in the picker until its table reads `missing: 0`.

Closed after that: **the six senses** — receipts in the console, recall from the
timeline (a deleted sentence, with its date, back as a copy), resume of the desk
and the caret, `#watch` directives that pin a lens from a line in a note, the
impact of a delete before it happens, and a `Continue` line for what this hour
usually means. All of them read state the kernel already kept, and none of them
writes without a click; the rules and the off-switches are in
`docs/SENSES.md`.

Closed after that: **presets and query chips**, which were a question about
reach rather than a feature. Four workspaces — security notebook, research desk,
operations runbook, course — ship as *content*: files, lenses and a rule that
only reports, applied from a picker that lists the exact paths and what the
preset assumes before anything is written. And the blank intent bar now offers
five chips that write real query syntax into the bar, so `state:open` is learned
by clicking rather than by reading. See `docs/PRESETS.md` for the contract.

Closed: everything the roadmap listed, except two things it now states plainly.

| Item | State |
| --- | --- |
| 1 module signatures | done — ECDSA P-256 over the body, verified before any code runs |
| 2 catalog and updates | done — a catalog URL, a version diff, and the capability delta shown before installing |
| 4 ergonomics | done — split stage and drag-to-rail; **multi-cursor is not done**: it needs an editor core that owns the text, which the native textarea deliberately is not |
| 6 co-editing | done — live three-way merge in the editor between sessions of the same machine, and **across machines** through `relay/` (a room, a token, no server state) |

Closed after the roadmap was written: 3 (WASM, with the memory quota that item 7
asked for, enforced by the runtime instead of the host), lenses, multiverse,
backfill, and the causal genealogy of `why` (a write points at the write that
caused it, and a chain can be isolated).
