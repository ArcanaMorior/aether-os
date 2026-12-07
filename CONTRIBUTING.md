# Contributing to AETHER OS

AETHER is small on purpose. The fastest way to keep it good is to keep every
change justified: no dependency that replaces thirty lines, no abstraction with
one caller, no animation that costs a frame for decoration.

## Setup

```bash
git clone <your-fork-url> aether-os
cd aether-os
npm install
npm run dev          # http://localhost:5173
```

Node 22.12+ is required (Vite 8). There is no backend, no database and no
network call at runtime.

## The gates

Run these before opening a pull request:

```bash
npm run verify       # typecheck + unit tests + production build + gzip budget
npm run test:e2e     # Playwright on Chromium and Firefox
```

On Linux you can also run the full browser matrix:

```bash
npx playwright install --with-deps
npm run test:e2e:all # adds WebKit
```

A pull request is ready when `verify` passes, the new behaviour has a test, and
the gzip budget still passes. CI runs the same commands plus the WebKit job.

## Adding a module

```bash
npm run new:app sensors
```

The script creates `src/apps/sensors/` and prints the registry entry to paste
into `src/apps/registry.ts`. A module is just a mount function:

```ts
import type { AppContext, AppModule } from "@/kernel/apps";

function mount(ctx: AppContext): () => void {
  const root = document.createElement("div");
  root.textContent = "Hello from a module";
  ctx.root.append(root);

  // Optional: publish an output port, register commands, react to pipes.
  const publish = ctx.pipes.output({ id: "reading", name: "Reading", kind: "number" });
  const stop = ctx.commands.register({
    id: "sample",
    title: "Sensors: sample now",
    run: () => publish(42),
  });

  return () => {
    stop();
  };
}

export const module: AppModule = { mount };
```

Rules for modules:

- Never import the shell or another module. Talk through `ctx`, the event bus
  and pipes.
- Do not re-render the whole module on every tick; update the nodes that
  changed.
- Return a cleanup function and use `ctx.signal` for listeners and timers. A
  closed module must release everything it owns.
- Keep module CSS next to the module and style it with tokens only.
- Never hardcode colours. If a value is missing, add a token in
  `src/design/tokens.css` instead.

## Commands, themes and pipes

- **Intent commands** are registered through `ctx.commands.register` (module
  scope, cleaned up on close) or `kernel.intents.register` (global). Give them
  `keywords`, and a `prefix` when they accept an argument: `rename drafts`.
- **Themes** are token overlays validated by `defineTheme`. See
  [`docs/THEMES.md`](docs/THEMES.md).
- **Pipes** are session-only by design. A port is declared with `output()` or
  `input()`; the pipeboard connects them.

## Translations

User-facing strings go through `t("English source")` from `@/shared/i18n`.
Dictionaries live in `src/locales/<id>.ts` and are loaded as separate chunks;
the English strings stay the keys, so a missing translation degrades to English
instead of a blank label. When you add a string:

1. write it in English and wrap it with `t(...)`;
2. add the Italian entry in `src/locales/it.ts`;
3. run `npm test`, which checks that every key has a translation and that the
   placeholders match exactly.

Localise intent verbs with `prefixAliases` / `titleAliases` and add the
translated keywords, so `apri files` and `modalità tavolo` keep working.

## A language: the best first contribution

There are two jobs here, and neither requires understanding the kernel.

**Fix a draft.** Spanish is complete but was written in one pass and marked
`reviewed: false`. Read `src/locales/es.ts`, fix the wording, and run
`npm run i18n:audit`. If nothing breaks, open a pull request — a handful of
corrections is a perfectly good first contribution.

**Add a language.** Five steps, listed in full in [`docs/I18N.md`](docs/I18N.md):

1. copy `src/locales/it.ts` to `src/locales/<tag>.ts` and translate the values —
   the keys are English source strings and never change;
2. add a row to `LOCALES` in `src/shared/i18n.ts` with the endonym, the English
   name, the BCP-47 tag and `reviewed: false`;
3. add the loader line in the same file;
4. add the tag to the regex in `scripts/check-budget.mjs`;
5. `npm run i18n:audit` until `missing: 0`.

The gate prints a table and fails on five things: a missing string, a placeholder
that differs from the source (`{count}`, `{path}`), a plural category the language
does not have, an empty translation, and a language with no loader. That is why
**no half-translated language is ever offered in the picker**: the registry is the
promise.

Set `reviewed: true` only after a native speaker has read the whole table. Until
then the audit shows `draft`, honestly.

## Code rules

- Zero runtime dependencies. `devDependencies` must be tooling only.
- TypeScript strict; no `any`, no `@ts-ignore`, no non-null assertions unless a
  comment explains why the invariant holds.
- Animate `transform` and `opacity` only, and respect `prefers-reduced-motion`.
- Every interactive element needs hover, focus-visible and disabled states, a
  keyboard path and an accessible name.
- Text contrast must pass WCAG AA; the contrast suite is part of `npm test`.
- Comments explain *why*, not *what*. The code already says what.

## Tests

- Behaviour change → a test that describes it.
- Bug fix → a regression test that fails before the fix.
- Kernel, VFS, history, pipes, SDK and persistence belong in `tests/*.test.ts`.
- User-visible flows belong in `tests/e2e/`. Use the helpers in
  `tests/e2e/helpers.ts`, including `errorGuard(page)`.
- Prefer a real interaction over a synthetic event when testing the UI.

## Commits and pull requests

- Conventional commits: `feat(scope): …`, `fix(scope): …`, `docs: …`,
  `test: …`, `chore: …`.
- One logical change per commit. Keep unrelated formatting out.
- Describe the user-visible effect and how you verified it. Screenshots help for
  visual changes.
- Do not bump the version or edit generated files in a feature pull request.

## Reporting

- Bugs and ideas: open an issue with steps, expected and actual behaviour, and
  your browser.
- Security: see [`SECURITY.md`](SECURITY.md); please do not open a public issue
  for a vulnerability.

## Licence

Cutting a release is described in [docs/RELEASING.md](docs/RELEASING.md): a tag
means the changelog explains it, the gate was green, and the demo runs it. Tooling
and documentation changes ride along with the next release instead of taking a
version number of their own.

By contributing you agree that your work is released under the
**AGPL-3.0-or-later** licence in [`LICENSE`](LICENSE). If that is a problem for
your employer, open an issue **before** writing code rather than after.

### Lint conventions for this repository

Two rules from the shared lint configuration do not fit this codebase, and both
are recorded here instead of being argued in every diff:

- `find-import-file-without-extension` is disabled in `.pi-lens.json`. The build
  uses `moduleResolution: "Bundler"` (see `tsconfig.json`), where extensionless
  relative imports are correct and Vite resolves them; adding `.ts` everywhere
  would be noise, not correctness.
- `console.*` lives only in `src/shared/log.ts`. Everything else calls
  `logWarn` / `logError`, so output has one door and one place to silence it.
