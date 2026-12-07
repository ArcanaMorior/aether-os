# Presets

A preset is a **workspace built for a kind of work**: a security notebook, a
research desk, an operations runbook, a course. It is the cheapest way this
system can open itself to more people, because it changes *content* and not the
interface: the stage, the intent bar and the four gestures stay exactly the same.

```bash
preset                 # open the picker
preset research        # open the picker on that card
```

The picker is also the third door on the first screen, next to "mount a folder"
and "sample workspace". Nothing is applied by typing: the card shows the floor
plan, and the write happens on a button.

---

## The contract

These five rules are what keep presets from becoming an ecosystem. The first four
are enforced by `tests/presets.test.ts`; the fifth is a review rule.

1. **A preset is data, never code.** It declares files, lenses and rules. If a
   category needs behaviour that is not in the kernel, it needs a *module*
   (`npm run new:app`, see `docs/MODULES.md`) — not a preset with a script in it.
2. **Nothing is overwritten and nothing is deleted.** A path that already exists
   is kept and reported as `already here`. There is no replace mode; resetting a
   workspace stays a separate, explicitly destructive action.
3. **Only `/system` is off limits.** The kernel keeps its own books there
   (`lenses.json`, `rules.json`, `recipes.json`, manifests). A preset writes user
   content and uses `kernel.lenses` / `kernel.rules` to add its own artifacts, so
   the workspace index, the timeline and `whatif` see them like anything else.
4. **A rule may only report.** A preset rule is a `notify`, or a write whose
   target sits outside the tree it watches. A rule that writes where it listens is
   a loop, and a preset is not allowed to ship one.
5. **One page of content per file.** A preset that needs a manual to explain
   itself is a manual, not a preset. If a new user cannot reach the "oh" in five
   minutes with only the four gestures in `docs/ONBOARDING.md`, the category is
   not ready — the fix is the content, not more chrome.

## What a preset declares

```ts
export interface Preset {
  id: "red-team" | "research" | "runbook" | "teaching";
  title: string;          // English source; the shell renders t(title)
  summary: string;
  firstMove: string;      // the one gesture that makes it pay off
  glyph: string;          // an icon name from design/icons
  assumes: PresetAssumption[];  // "mount" | "bridge" | "terminal"
  files: Array<{ path: string; content: string }>;
  lenses?: Array<{ name: string; query: string; kind?: "list" | "count" }>;
  rules?: Array<{ name: string; when: RuleWhen; actions: RuleAction[] }>;
}
```

`assumes` is an honesty field, not a permission: it names what the preset leans
on — a folder you mounted read-only, a bridge you started, a terminal — so the
card can say it *before* you apply anything.

## Cost, and why it is zero in the hot path

The catalog (`src/kernel/presets/index.ts`) carries only metadata: titles, the
paths each preset writes, counts. Each preset's prose is its own dynamic import,
so the entry chunk pays for the list and nothing else. `npm run budget` measures
it like every other chunk; a preset that grows past `moduleJs` is prose to cut,
not a limit to raise.

Adding a category is three steps:

1. `src/kernel/presets/<id>.ts` — the content.
2. one entry in `PRESETS` — the metadata the boot sees.
3. one line in `LOADERS` — the lazy import.

Then `npx vitest run tests/presets.test.ts`: if the summary and the chunk
disagree, the test fails before a user ever sees the card.

## The four that ship

| id | For | The lens it pins |
| --- | --- | --- |
| `red-team` | security research: findings, hypotheses, evidence trail | `tag:finding state:open` |
| `research` | non-fiction and long-form: sources, open questions, draft | `#question state:open` |
| `runbook` | operations: deploy, incidents, a sev-one rule that speaks | `path:/runbooks state:open` |
| `teaching` | courses: syllabus, lessons, exercises to grade | `path:/course/exercises state:open` |

A preset is workspace content, so it exports, travels in a bundle with a
SHA-256 digest and
appears in the timeline like any other write. If you author one for a category
that matters to you, sharing it is a bundle with a digest — there is no
marketplace, no account, and no server, on purpose.
