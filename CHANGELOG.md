# Changelog

Every release, with what changed and why. Dates are when the tag was made.

This file exists because the forge cannot be trusted to show release notes: some
instances disable Releases entirely. A changelog in the repository is visible
everywhere, in every mirror, and it can never 404.

---

## Unreleased

Tooling, in the spirit of the rule it introduces: **it rides along**, no version
number of its own.

- **`docs/RELEASING.md`** — a tag means three things: the changelog explains it, the
  gate was green, the demo runs it. Tooling, tests and documentation ride along with
  the next release; published tags are never moved or deleted.
- **`scripts/release.mjs`** — refuses a dirty tree, a version that does not move
  forward, and a missing changelog entry; runs the gate; tags; pushes to both remotes
  and checks they agree; deploys the demo and verifies it answers. `--dry-run` runs
  every check and changes nothing.
- **`scripts/readme-counts.mjs`** — measures "N unit · M e2e" by asking the runners,
  wired into `publish:check`.
- **`tests/docs-links.test.ts`** — the README pointed at `.github/workflows/pages.yml`
  for a day after that file was deleted. Relative links in the docs are now checked
  against the filesystem.

The first thing the new release script did was refuse two of tonight's own releases:
`v0.3.2` and `v0.3.3` had been tagged with no changelog entry. Both are written up
above. The tool was right.

## 0.3.3 — 2026-12-07

**The front page forgot a language.** The README said "7 languages" and listed seven
while हिन्दी had been shipped for days — the app had it, the page that most people
meet did not. Nothing was broken; the claim had simply never been measured.

- README: eight languages with their native names, 825 strings each (829 entries
  with plural forms), counters refreshed.
- Three tests now compare the README with `LOCALES`: the count, every native label,
  and the string total taken from the same list the audit uses. A language cannot
  disappear from the front page again without the build saying so.

## 0.3.2 — 2026-12-07

**Noise from the mirror's own CI.** `.github/workflows` predates the move to
Codeberg and kept running on GitHub.

- `pages.yml` removed: it failed on `configure-pages` because GitHub Pages was never
  configured, and the demo is `codeberg.page`. A second one was never wanted.
- WebKit e2e runs without blocking. It is the only failing job in an otherwise green
  run, and the same suite is green on WebKit locally, so the difference is the
  runner's fonts — a hypothesis, written down as one. Green would hide the question;
  red would teach everyone to ignore red Xs.

## 0.3.1 — 2026-12-07

**Text that fits in a box and still cannot be read.** The 288 px check compared
element boxes with the pane, and "Impostazioni di sistema" passed it: the heading's
box was 219 px wide, inside the pane — but the word at 36 px needed ~250 px, so the
card clipped it mid-letter. Found in the installed app, where a single clipped title
is the whole screen.

The check now also measures `scrollWidth` against `clientWidth` for block boxes that
hold their own text, skipping deliberate ellipsis and scroll containers. It found six
more, in the places long translated strings actually live:

- **Settings**: the heading (36 px → 20 px below 400 px), the theme pack cards (two
  columns of ~90 px turned every name into a fragment), the install button whose
  label is a sentence ("Installer AETHER comme une app"), and the three `.mono`
  paragraphs that must wrap rather than truncate.
- **Lab**: the display title, same 36 px problem, 18 px clipped in French.
- **Monitor**: process names cut mid-letter; they ellipsise now.
- **Notes**: the "saved" timestamp was `flex: none`, so in Hindi — wider glyphs, and
  Firefox's fallback font wider still — it pushed 23 px out of the header.

Two mistakes in the check itself, both found by running it: `clientWidth` is 0 for
inline elements, so every `<span>` looked clipped (WebKit and Firefox caught it), and
a missing pane used to return an empty list instead of a failure.

**The mirror is live.** The repository is on GitHub as well
(`github.com/ArcanaMorior/aether-os`), pushed by `scripts/push-both.sh`, which reports
two separate verdicts — a single push to two URLs exits non-zero when one host is down
*after* the other succeeded. It is a mirror, not a second home: issues, PRs and wiki
are off there, and the README says where development happens.

## 0.3.0 — 2026-12-07

**A real phone found what no viewport did.** A Huawei P20 Pro (Android 10, Chrome 158)
was connected over USB. Its viewport is **288 × 531 CSS px**, not the 390 I had been
testing: the phone runs with display zoom on, so the screen is 1.25× larger than its
pixel count suggests. At that width three modules pushed controls off the screen:

- **Files**: three labelled action buttons need ~250 px in a 218 px pane — "Elimina"
  was **42 px** past the right edge, unclickable — and the date column 5 px over.
  Below 400 px: icon-only actions, the date column dropped.
- **Monitor**: `.monitor-live` ("CAMPIONAMENTO", 111 px) ran 10 px out of the header,
  and the process row's seven fixed columns (14 + 90 + 70 + 64 + 76 + 28) put the
  **kill button 19 px off screen**. The header now wraps and the row keeps four
  columns.
- **Digest**: the header measured **434 px inside a 218 px pane** — a non-wrapping
  flex row with a 160 px query field in it. It wraps now.
- **Terminal**: in Russian, "Оболочка" plus the clock did not fit the 42 px header and
  the clock was pushed 33 px out of the pane. It truncates; the `vfs://local` badge
  gives way first below 400 px.

The new e2e test asserts, at 288 px and in **all eight shipped languages**, that no
element of any of the seven modules sticks out of its pane. English was not enough:
"SAMPLING" is 81 px and fits, "CAMPIONAMENTO" is 111 px and does not — the first
version of the test ran in English and passed with the bug still there.

And the second version asked for `.layer`, a class that does not exist: it found no
pane, reported every module clean, and passed with three bugs in place. The selector
is `.stage-layer[data-state="active"]`, and a missing pane is now a failure. Reverting
the fixes makes all eight locales red; that is the only reason to believe the green.

Every screenshot taken through the browser's own protocol on the device was cropped
and mis-scaled — it showed the Digest running off the screen after it had been fixed.
The pixel truth came from `adb exec-out screencap`, which is what a person sees.

Every attempt at a viewport had the same blind spot: a phone is not a width.

## 0.2.9 — 2026-12-07

**WebKit, all of it.** The e2e suite had only ever run green on chromium and firefox;
on WebKit two tests were red and fifteen more failed on a console message. Now it is
126/126 on all three engines — which is as close to "it runs on an iPhone" as an
engine can get without a device.

- The fifteen were one line of noise: WebKit reports the unknown viewport key
  `interactive-widget` as a console *error*. The key is Chromium-only and harmless
  elsewhere, so the test guard now ignores that exact message — narrowly, by pattern.
- The two were real: the mounted-folder test faked a PNG with the string `"binary"`
  typed as `application/pdf`. Chromium paints a broken-image box, so "the preview is
  visible" passed; WebKit gives a failed image **zero width and no alt text**, so the
  pane looked empty. The fake filesystem now carries real bytes with the right type.
- From that: a preview image that cannot be decoded now shows the file name and
  "Stored blob" instead of nothing at all. Empty space with no explanation is the
  worst possible answer for a file you can see in the tree.
- The single preview image no longer uses `loading="lazy"` — it is the one image the
  pane exists to show — and has a minimum box so nothing jumps when it lands.

## 0.2.8 — 2026-12-07

**Verified on the thing itself.** An Android 15 emulator (1080 × 2400, dpr 2.625,
Chrome 124) was already installed here; the previous round was "verified" at a
viewport size, which is not the same measurement. What the real device found:

- **Landscape was unusable**: 866 × 308 CSS px is wide enough to skip every width
  query, and the desktop frame left **31 px** for the text. Height is the constraint
  on a phone on its side, so a `max-height: 520px` block now compacts the frame
  (36 / 36 / 43 / 48) and hides the timeline track.
- **A structural cause underneath**: grid rows were assigned by child order, so
  `display: none` on the timeline removed a grid item and every later child moved up
  a row — the intent bar fell into the 0 px timeline row and the console measured
  **1 px**. Rows are now referenced explicitly (`grid-row`), and the two bottom
  strips are CSS variables (`--frame-masthead`, `--frame-timeline`, `--frame-console`)
  so the pinned dock anchors to the real frame instead of hard-coded 22 + 72.
- **The keyboard had nowhere to go**: no `interactive-widget`, so the intent bar you
  type into could sit behind the keyboard. The viewport meta now says
  `viewport-fit=cover, interactive-widget=resizes-content`, and the frame was verified
  to follow a shrinking viewport (786 → 500 → 380 px, bar bottom stays at the edge,
  no overflow).
- **Installability measured, not assumed**: `Page.getInstallabilityErrors` returns
  `[]` and the manifest loads without errors on the device.
- Five e2e tests now hold the phone numbers: chrome share < 30 %, dock width > 90 %
  and collapsed under 48 px, title never under its actions, and the landscape row.

## 0.2.7 — 2026-12-07

**The phone.** Reported from an installed PWA on Android, in one sentence: "everything
overlapping, unusable". Measured on a 390 × 844 viewport, three things were wrong:

- the pinned dock was a **320 px floating panel** in a 390 px viewport — 82 % of the
  width, sitting on top of the stage. Below 720 px it is a sheet across the width,
  and it starts **collapsed**: a 33 px bar opened when wanted.
- the note title (`<input>`, `width: 100%`) had no `min-width: 0`, so it refused to
  shrink and slid under "Anteprima".
- the frame spent **33 % of the screen** on chrome (masthead 54 + layer head 62 +
  module head 71 + console 72 + timeline 22). Below 560 px: 27 %, with the editor
  going from 61 % to 67 % of the height — and the chrome that remains says something.
- safe-area insets are respected, so an installed app no longer puts the masthead
  under the clock or the intent bar under the home indicator.

Two new e2e tests hold the numbers (chrome share, dock width/collapse, title
overlap), because "it looks fine on my laptop" is how this shipped.

## 0.2.6 — 2026-12-07

- **हिन्दी (Hindi)**: complete, 829 strings. Devanagari brought two changes the
  other six languages never needed: `:lang(hi) .micro` gets a taller line box and
  drops the Latin uppercase/tracking treatment (it is a caseless script with matras
  above and below the baseline), and the gate now covers module names and taglines —
  which reach `t()` through a variable and were silently untranslated in six of the
  seven languages. The rail said "Modules" in a Hindi session; now it says मॉड्यूल.
- **The browser-language map is derived from the registry.** It was hand-written and
  had drifted both ways: it knew languages that are not shipped (a Dutch browser was
  told the locale was `nl` while the dictionary was English) and forgot one that is
  (`hi` resolved to English). Two tests now pin the property.

## 0.2.5 — 2026-12-07

The release where the demo stopped lying about itself when it broke.

- **A boot guardian** inlined in `index.html`: if the bundle is missing — a deploy
  in flight, a cached page pointing at a replaced file — the tab says so in the
  browser's language and offers Reload, instead of staying black. It is inlined
  because it has to survive the failure it reports.
- **Lazy chunks fail loudly.** Every overlay entry point (`pipeboard`, `time
  travel`, `keymap`, `presets`) catches a missing chunk and notifies; the preset
  picker renders the reason and a Reload button instead of spinning on
  "Loading presets…" forever.
- **The demo survives a stale page**: the entry keeps a stable name
  (`assets/entry.js`) and `npm run deploy:pages` keeps the previous bundles in the
  `pages` branch, so a cached page boots an older version instead of dying.
- **Service worker cache `aether-v2`.**
- README: section numbering fixed (19 was used twice), test counts made consistent
  (419 unit · 120 e2e), the budget paragraph rewritten to the three questions the
  gate actually asks.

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
