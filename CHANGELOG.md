# Changelog

Every release, with what changed and why. Dates are when the tag was made.

This file exists because the forge cannot be trusted to show release notes: some
instances disable Releases entirely. A changelog in the repository is visible
everywhere, in every mirror, and it can never 404.

---

## 0.2.4 — 2026-12-07

Seven languages, and a budget gate that stops conflating two questions.

- **Русский** and **简体中文**, complete: 810 strings each, zero missing, placeholders
  verified. Russian ships real plural forms (`1 файл`, `2 файла`, `5 файлов`) — the
  base key is the *many* form and `|one`/`|few` are explicit.
- **Português (Brasil) removed** before release. It was complete; a seventh
  dictionary is a seventh thing to keep true, and Cyrillic and Chinese exercise the
  plural engine and line-breaking in ways a second Romance language never would.
- **The gzip budget now separates code from dictionaries**: `JS (code) 134.6/250`
  and `JS (locales) 116.1/200`. Counting them together answered neither "is the
  program small?" nor "how many languages ship?", and only one dictionary is ever
  fetched at runtime.

## 0.2.3 — 2026-12-07

- **Português (Brasil)**, complete: 810 strings, 0 missing, placeholders and plural
  categories verified. Draft, like the others, pending native review.
- The i18n audit now resolves a chunk whose tag is not a valid identifier
  (`pt-BR` exports `ptBR`) instead of silently registering an empty dictionary —
  a failure mode that would have shown up as "808 strings missing" and wasted an
  afternoon. The same rule covers `zh-Hans`.

## 0.2.2 — 2026-12-07

Two more languages, and a gate that runs before the commit exists.

- **Français and Deutsch**, complete: 810 strings each, zero missing, placeholders
  and plural categories verified. Both are drafts (`reviewed: false`) — German is
  the first to watch, because its labels are the longest of the five and the audit
  does not measure width.
- **`npm run hooks:install`**: a versioned `pre-commit` hook that runs the
  typecheck and the unit suite. A gate that depends on remembering is not a gate.
- The picker now offers five languages: English, Italiano, Español, Français,
  Deutsch.

## 0.2.1 — 2026-12-07

The first minute, and a handoff that can be attributed.

- **The sample workspace now starts with a live instrument.** The last line of the
  welcome note is a `#watch state:open` directive, so a panel appears by itself on
  first boot and counts the open tasks as you write them — the feature stops being
  something you have to know about.
- **Bundles are signed** (ES256, one key per profile, fingerprint shown on export
  and on import). Unsigned bundles still open and say so. The digest proves the
  bytes were not changed; the signature is what says who produced them.
- **Fixed**: the pinned dock was painted under the context column and read as two
  texts colliding; a `position: fixed` host trapped its z-index at level 0.
- **Fixed**: the console truncated data ("…3.6 K…") to keep a decorative label.
- **Fixed**: six places in the interface and the docs called the bundle "signed"
  when it only carried a digest.
- **README**: a link to the live build is now the first thing after the title —
  a visitor could not find the demo at all.

## 0.2.0 — 2026-12-07

The senses, the presets, and a workspace for everyone.

- **Presets**: four workspaces as *content*, not code — security notebook,
  research desk, operations runbook, course. Each card lists the exact paths it
  writes and what it assumes before anything is written, and a second apply never
  overwrites yours. See [`docs/PRESETS.md`](docs/PRESETS.md).
- **Six senses**: receipts in the console, recall of a deleted sentence with the
  date it existed, the desk and the caret coming back, a `Continue` line for what
  this hour usually means, impact before a delete, and `#watch` directives that
  turn a line in a note into a live lens. See [`docs/SENSES.md`](docs/SENSES.md).
- **Query chips**: the blank intent bar writes real syntax (`state:open`,
  `has:link`, `since:7d`) that you learn by editing it.
- **Languages as a contract**: English, Italiano and Español are complete — the
  picker only ever offers a language whose every string is translated, enforced by
  [`tests/i18n-coverage.test.ts`](tests/i18n-coverage.test.ts) (`npm run i18n:audit`).
- **License**: AGPL-3.0-or-later. Used by everyone, closed by nobody.
- **Fixed**: the note delete control was invisible — an SVG parsed without `xmlns`
  lands in no namespace, keeps its attributes, gets a zero box and paints nothing;
  the console also truncated data to keep a decorative label.
- 414 unit tests, 116 end-to-end on Chromium and Firefox, zero runtime
  dependencies, 50 KB of gzipped entry.

## 0.1.0 — 2026-12-06

The first coherent whole: kernel, virtual filesystem, six modules, live pipes,
time travel, adaptive modes, contextual halo, command bar with recents, theme
packs, JSON export/import, versioned persistence and a documented extension SDK.
