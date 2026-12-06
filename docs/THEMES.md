# Themes and tokens

AETHER has three layers of visual decisions:

1. **Semantics** — `design/tokens.css`: type, spacing, radii, motion, semantic
   colours (`--ok`, `--warn`, `--danger`), accents.
2. **Theme pack** — a neutral overlay applied as CSS custom properties by
   `design/theme.ts`.
3. **Module CSS** — consumes tokens only; never raw hex values.

The kernel has no opinion about any of this. The shell applies the pack; modules
inherit it automatically.

---

## Add a pack

Append to `THEME_PACKS` in `src/design/theme.ts`:

```ts
{
  id: "clay",
  label: "Clay",
  description: "Soft warm surfaces for daylight editing.",
  dark: {
    "--bg": "#151210",
    "--surface": "#1c1815",
    "--surface-2": "#241f1b",
    "--ink": "#f2e9df",
    "--ink-2": "#b8a89a",
    "--line": "rgba(242,233,223,0.12)",
  },
  light: {
    "--bg": "#f4ede4",
    "--surface": "#fffaf3",
    "--surface-2": "#f2e8dc",
    "--ink": "#1e1611",
    "--ink-2": "#65574a",
    "--line": "rgba(30,22,17,0.14)",
  },
}
```

Only these keys are accepted:

```text
--bg --bg-deep --surface --surface-2 --surface-3 --surface-raised
--ink --ink-2 --ink-3 --ink-inverse --line --line-strong
--grid-line --selection --code-bg
```

Anything else throws from `defineTheme`, so a typo cannot silently ship a broken
theme. The pack appears automatically in Settings → Theme pack. Hovering or
focusing a pack previews it live; leaving restores the committed pack. Clicking
commits the choice, saved under `aether.theme.pack` and re-applied on boot and
when dark/light changes.

If you build a standalone plugin, validate the object first:

```ts
import { defineTheme } from "@/sdk";

export const clay = defineTheme({
  id: "clay",
  label: "Clay",
  description: "Soft warm surfaces for daylight editing.",
  dark: { "--bg": "#151210" },
  light: { "--bg": "#f4ede4" },
});
```

Then register it in `THEME_PACKS` (the registry is intentionally static so the
boot path stays synchronous and dependency-free).

---

## Contrast checklist

Before shipping a pack:

- primary text (`--ink` on `--bg` and `--surface`) ≥ 7:1.
- secondary and tertiary text (`--ink-2`, `--ink-3` on `--surface-2`) ≥ 4.5:1.
- accent text on `--surface-2` ≥ 4.5:1; text on the accent ≥ 4.5:1.
- verify the pack in both appearances, with all four accents.
- check focus rings on `--surface-2`, the command bar and the halo.
- check the file tree active row, selected text, and the terminal caret.
- do not lower `--line` below 8% opacity on dark or 10% on light.

`tests/contrast.test.ts` enforces the numeric rules for every
pack × appearance × accent combination by reading `tokens.css`. A new pack
fails the suite before it can ship, so the checklist above is executable rather
than aspirational.

---

## Accent and semantic colours

Accents are tuned separately for dark and light in `tokens.css`. A theme pack
must not override them: `--accent-soft` and `--accent-line` are derived with
`color-mix`, so an arbitrary accent can break the hierarchy. Add a new accent in
`tokens.css` and the `Accent` union in `shared/types.ts` only if it passes the
contrast checklist for both appearances.

---

## Design rules

- Spacing is a 4 px scale (`--space-1…10`). Do not introduce arbitrary gaps.
- Borders are 1 px (`--border`); radii come from `--radius-*`.
- Motion uses `--dur-*` and `--ease*`; animate `transform` and `opacity` only.
- Any visual state must be reachable by keyboard and must define
  `focus-visible`.
- Components reference tokens; the only raw colours live in `tokens.css` and
  theme packs.
