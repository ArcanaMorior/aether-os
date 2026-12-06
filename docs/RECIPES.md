# Recipes for changing this codebase

The honest gap in the docs was this: the invariants are written down, but not
*where to put your hands*. Each recipe below is a real change someone made, with
the files it touched and the test that proves it still works.

Before any of them: `npm run verify` green, and read `docs/ARCHITECTURE.md`.

## Add a query field (`foo:bar`)

1. `src/kernel/query.ts` — add the name to `FIELDS`, handle it in `scoreDoc`
   (return `null` when it does not match, add to the score when it does).
2. `tests/query.test.ts` — one test that it matches, one that it does not, one for
   the ranking effect if it has any.
3. `docs/` or the lens hint in the intent bar, so people can discover it.

## Add a rule action

1. `src/kernel/rules.ts` — extend `RuleAction` and `validateRule`.
2. `src/kernel/rule-runner.ts` — execute it in `runAction`, **inside**
   `kernel.withCause` (that is what makes `why` answerable) and behind
   `kernel.capabilities.check` if it writes.
3. `src/kernel/retro.ts` — decide what the action means in a dry run.
4. `src/shell/pipeboard.ts` — the form needs to offer it.
5. Tests: `tests/rule-runner.test.ts` (fires, refuses), `tests/retro.test.ts`
   (the verdict), one e2e in `tests/e2e/rules.spec.ts`.

## Add a capability surface to modules

1. `src/kernel/modules.ts` — `ModuleCapabilities` + `parseModule`.
2. `src/kernel/module-caps.ts` — the check and the human label.
3. `src/shell/module-loader.ts` — the guard (`guardFs` for page, `handleRpc` for
   worker).
4. A **negative test**: a module that tries it and fails.

## Add a schema field to the persisted state

1. `src/kernel/persistence.ts` — bump `STATE_SCHEMA`, add a migration step.
2. `tests/persistence.test.ts` — a payload from the previous schema still boots.
3. `src/kernel/kernel.ts` — `buildState` and `readState` must round-trip it.

## Add a panel or a dialog

1. New file in `src/shell/` + its CSS, mounted lazily from `shell.ts` or opened by
   an intent (`src/shell/commands.ts`).
2. `openModal`/`closeModal` from `design/platform.ts` — never `showModal` directly:
   the fallback path exists for old engines.
3. `tests/e2e/a11y.spec.ts` — add it to the axe sweep; that test has already
   caught a real bug (`role="list"` without list items).
4. Check the budget: `npm run build && npm run budget`.

## Where the sharp edges are

| Edge | Why it bites |
| --- | --- |
| The entry chunk (47 KB gz) | Anything imported by the kernel or the shell pays for boot. Lazy-load it or argue for the raise in `scripts/check-budget.mjs`. |
| `kernel.fs.write` | Every write must go through it: the audit, the timeline, the index and the mirror all hang off that one place. |
| `withCause` | A write outside a cause is attributed to "you". If it was a rule, a merge or a backfill, say so. |
| The native textarea | The editor's speed comes from *not* owning the text. Do not "fix" it by mounting a framework. |
| Sessions and the timeline | `history.flush()` before forking, or the last seconds of work vanish into an older snapshot. |
