# Architecture

```
kernel/      state and rules, no DOM
design/      primitives: tokens, dom, icons, platform fallbacks, storage, crypto
shell/       presentation: orchestrator, chrome, stage, overlays
apps/        modules: notes, files, terminal, monitor, settings, lab, digest
bridge/      the loopback daemon (the only thing outside the tab)
```

## The five invariants

1. **The kernel never imports the shell or the DOM.** If a feature needs a
   document, it lives in `shell/` or `design/`.
2. **Every mutation goes through one place.** `kernel.fs` is the single sink; that
   is why the audit can attribute every write and why the timeline can replay it.
3. **Capabilities are checked at the boundary, not inside modules.** A module
   receives a filtered filesystem, never the kernel.
4. **Anything that can be lazy is lazy.** Overlays, the store, crypto, the live
   runner, rules engine and the scrubber are their own chunks; the entry stays
   the hot path.
5. **No runtime dependencies.** Not a preference — the budget gate measures it,
   and the performance contract depends on it.

## Where a feature goes

| Change | Where |
| --- | --- |
| A rule about files, a new event, a query field | `kernel/` + a unit test |
| A surface, a panel, a dialog | `shell/` (lazy) or `apps/` |
| A colour, a space, a duration | `design/tokens.css` only |
| Running something on the machine | `bridge/`, never the browser |

## The flow of a write

```
module → guarded fs → kernel.fs.write → fs:change
                                      ├── audit (cause)
                                      ├── history (diff snapshot)
                                      ├── index (touch one path)
                                      ├── persistence (debounced)
                                      └── link (mirror to other sessions)
```

Everything downstream of `fs:change` is a subscriber: adding a feature that
watches the workspace means subscribing, never patching the write path.

## Time and causes

`history` stores diff patches, so a state is materialised by replaying them
(cached per index). That one decision powers three features: the scrubber, the
branch/fork, and `whatif` — replaying the past through a rule. If you change the
patch format, those three change with it.
