# Writing a module

A module is **one file**. It declares what it can touch in a header comment, and
it receives a context that contains exactly that.

```js
/* aether-module: {
  "id": "kanban",
  "name": "Kanban",
  "tagline": "A board over notes",
  "version": "1.0.0",
  "capabilities": {
    "fsRead": ["/notes/**"],
    "fsWrite": ["/notes/**"],
    "pipes": true,
    "commands": true
  }
} */
export default {
  mount(ctx) {
    const root = document.createElement("div");
    root.className = "app";
    root.textContent = `kanban sees ${ctx.kernel.fs.list("/notes").length} entries`;
    ctx.root.append(root);
    ctx.setTitle("Kanban");
    return () => root.remove();
  },
};
```

Install it from **Modules** in the intent bar (`modules`): the panel shows the
grant first and writes the file only if you accept. Restart to load it.

## The capabilities

| Capability | Means |
| ---------- | ----- |
| `fsRead: ["/notes/**"]` | may read (and list) those paths. `**` covers the folder itself |
| `fsWrite: ["/notes/**"]` | may write, create, remove there |
| `pipes: true` | may declare pipe ports |
| `commands: true` | may register intent-bar commands |

Omitted means **none**: a module with no `fsRead` cannot read a single byte.
`"*"` is allowed but it is a decision, and it is visible in the panel.

## What the context gives you

`ctx.root`, `ctx.setTitle`, `ctx.setWidgets`, `ctx.notify`, `ctx.onParams`,
`ctx.isActive`, `ctx.onVisibility`, plus:

- `ctx.kernel.fs` — a **guarded** filesystem. Reads and writes outside the grant
  throw, and the error appears in the module's own panel.
- `ctx.pipes` — only if `pipes` is granted.
- `ctx.commands` — only if `commands` is granted.

Everything else is absent on purpose: a module does not get the event bus, the
process manager, the history, the recipes, the audit or the capability book.
A module that reaches for them fails inside its own panel and cannot affect the
workspace.

## Rules of the house

1. **No hidden writes.** The kernel records every write with the module as its
   cause, so `why` names it.
2. **No layout of the app.** A module styles its own surface; tokens live in
   `design/tokens.css` and are the only source of colour.
3. **Return your cleanup.** A function returned from `mount` runs when the module
   closes; remove listeners and DOM there.
4. **Keep it lazy.** Large data goes in a chunk, not in the entry.
5. **Nothing leaves the tab.** No network calls to third parties; if a module
   needs the machine, it goes through the bridge, which the operator must pair
   and whose allowlist the operator writes.

## Recording a hostile module

There is a test for exactly that: a module that tries to write outside its grant
mounts, throws, and leaves the filesystem untouched (`tests/module-guard.test.ts`
and `tests/e2e/modules.spec.ts`). If you change the loader, those must still pass.
