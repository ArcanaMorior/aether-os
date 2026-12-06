# Testing: which test for which change

| You touched | Write | Where |
| ---------- | ----- | ----- |
| `kernel/vfs`, `history`, `merge`, `query`, `rules`, `retro`, `capabilities`, `modules` | unit | `tests/<area>.test.ts` |
| `design/*` primitives | unit if pure, e2e if it touches the DOM | `tests/` |
| A surface, a dialog, a keyboard path | e2e | `tests/e2e/<area>.spec.ts` |
| Anything on the boot path | e2e + `npm run perf` | `tests/e2e/perf.spec.ts` |
| A new chunk | check the budget | `npm run budget` |

## The gates

```bash
npm run verify      # typecheck + unit + build + budget
npm run test:e2e    # Chromium then Firefox, one project at a time
npm run perf        # the performance contract, alone, one worker
```

`verify` is the one that must always pass. `test:e2e:all` adds WebKit; the
projects run **one after another** on purpose: three engines at once measure the
machine, not the app, and produce flakes in unrelated specs.

## Conventions

- **A test names the behaviour, not the function**: `"a rule appends when a note
  gains the trigger text"`, not `"test record()"`.
- **Negative tests are the point**: a hostile module, a refused capability, a
  rule that would loop, a bridge without a token.
- **No sleeping to make a test pass.** If a test needs a clock, inject one
  (`new Kernel({ now })`); if it needs a frame, poll for the outcome.
- **e2e asserts what a person sees**: a toast, a row, a count — not internal
  state, unless the state is the assertion (the audit, the file content).
