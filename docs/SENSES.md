# The senses

The repository already had four **powers** — ask, explain, compose, act — and they
are verbs: things *you* do. This is the other half, and they are **senses**:
things the system does to you, quietly, because it remembers everything.

Every one of them is a lookup with good timing, never a trick: the kernel already
keeps the timeline, the index, the link graph, the audit and the event bus, so
"sensing" something is reading a book that was already written. That is the whole
design, and it is why they can be believed.

```text
receipts   the console says what the kernel just did
recall     a fragment you deleted is still findable, with its date
resume     the desktop comes back where you left it (per window)
forecast   a Continue line for what this hour usually means
impact     what depends on a path, before you delete it
directives a #watch line in a note becomes a live lens
```

## The three laws

1. **Speak only when the present is silent.** Recall contributes nothing when the
   live index has a hit. Forecast needs a habit to have happened twice at this
   hour. A sense that talks over the file you are reading is noise dressed as
   intelligence.
2. **Never write without a click.** Recall opens a dialog and writes only when you
   press *Bring it back* — as a **new** file, so recovery cannot become the next
   loss. Impact only warns. Resume only opens what was already open.
3. **Always say when.** Every recalled version carries its date. Every receipt is
   a count of events that actually fired. A memory without a date is a
   hallucination, and a receipt that cannot be wrong is a decoration.

## Where each one lives

| Sense | Code | Cost |
| --- | --- | --- |
| receipts | `shell/presence/receipts.ts` | lazy chunk |
| recall | `shell/presence/recall.ts` + `intent` provider | lazy chunk |
| resume | `shell/presence/resume.ts`, caret in `shared/caret.ts` | lazy chunk |
| forecast | `shell/presence/habits.ts`, hooks in `command-bar.ts` | one lazy call |
| impact | `kernel/impact.ts`, used by Files, Notes and `impact <path>` | shared, small |
| directives | `kernel/watch.ts`, attached from `main.ts` | lazy chunk |

The entry holds exactly two things: two nullable callbacks on the intent bar
(`BarSenses`) and the console line. Everything else is fetched after the first
paint, which is why the hot path did not grow by a kilobyte.

## The details that make them honest

**Receipts** batch by 380 ms and hold the line for four seconds, then hand it back
to the session counters. They say *writes*, *rules fired*, *values routed* —
nothing that is not an event.

**Recall** builds its revision table from `history.changes()`, capped at 900
versions and 1.5 M characters, skipping `/system`. It searches fragments of three
characters or more, and it keeps the newest matching version per path.

**Resume** is per **window** (`localStorage`), never in the workspace: `AGENTS.md`
says the desk stays per window, and two windows share a workspace but not a desk.
It restores *before* it starts tracking — at boot a module mounts and publishes its
own state (Notes opens its first note when given no path), so tracking first would
write the boot state over the record about to be read. Seven days old is a
straight face not worth keeping: the record is dropped.

**Forecast** needs `count >= 2` in that hour (or the ring next to it, so 23:00 and
00:00 are neighbours) and stays quiet for ten minutes after you last did it. A
timestamp from the future — clock skew, a laptop that slept through a timezone —
does not silence it.

**Impact** counts inbound links (absolute, relative and bare-name markdown), rules
whose pattern covers the path, lenses that name it, recipes that route it. It is
generous on purpose: a false positive costs one line in a warning.

**Directives** ignore fenced code (a note *about* the feature must not switch it
on), never read `/system`, and remove the lens when the line goes. The lens
carries `origin: "watch"`, so a lens nobody asked for never outlives the sentence
that asked.

## Turning them off

There is no switch, because none of them runs without you:

- receipts stop when nothing happens; they are a line, not a panel
- recall only appears in the intent bar when a search finds nothing
- resume: clear `aether.desktop.v1` (desk) or `aether.caret.v1` (caret)
- forecast: clear `aether.habits.v1`; `forgetHabits` is the one-liner
- impact: nothing to clear, it reads and forgets
- directives: delete the `#watch` line

## What was deliberately refused

Glow, parallax, sound, typewriter text, an "AI" badge: `AGENTS.md` §3 forbids
decoration that does not carry function, and a sense that performs is the fastest
way to lose the trust the other five earn. The magic here is that the answer is
*true*, and that it arrives before you ask.
