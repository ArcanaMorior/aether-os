# AGENTS.md — AETHER OS Engineering & Design Constitution

This file defines the architecture, the lightness constraints, the aesthetic
standards and the mandatory workflow for developing **AETHER OS** in this
repository.

It is the English translation of the working document; the Italian original is
kept in [`docs/AGENTS.it.md`](docs/AGENTS.it.md) and remains the reference if the
two ever disagree. Section numbers are preserved from it (5 and 6 were dropped
before publication) so that commit messages and reviews that cite "§2.3" keep
pointing at the same rule.

---

## 1. Vision and Foundational Paradigm

We are building **AETHER OS**: a conceptual/interactive operating system
radically different from classic desktops with their disordered windows.

- **Zero-Clutter Spatial Workspace**: no scattered icons, no overcrowded bars, no
  uncontrollably overlapping windows. The operating space adapts to the user's
  current intent.
- **Command-First Interaction**: every action (opening modules, navigating files,
  changing state, running commands) must be reachable both through the direct UI
  and instantly from the keyboard through the **Command & Intent Bar**.
- **Modular and Extensible**: functionality lives as modules/apps registerable in
  the kernel, without having to modify the OS core.

---

## 2. Hard Rules of Lightness and Performance (Non-Negotiable)

1. **Zero-Bloat Policy**:
   - Do NOT install heavy or redundant external libraries if the native platform
     or a few lines of clean code solve the problem.
   - Before adding any dependency, verify that it is strictly necessary and light.
2. **Granular State and Surgical Reactivity**:
   - No global re-render of the whole OS for local updates (e.g. a clock tick,
     input in an editor, a process log).
   - Rigorously separate **Kernel** state (processes, virtual filesystem, event
     bus) from the local state of **Apps**.
3. **Rendering & Animations at 60/120fps**:
   - Animate only compositor-friendly properties (`transform`, `opacity`). Avoid
     animations on `width`, `height`, `top`, `left`, or heavy shadows redrawn
     every frame.
   - Always respect `prefers-reduced-motion`.
   - Avoid expensive visual effects (e.g. nested `backdrop-filter: blur(...)` or
     dozens of simultaneous ones) that degrade performance.
4. **Modular Loading**:
   - Load modules and apps lazily/dynamically where possible, keeping OS boot
     instant.

---

## 3. Graphic and Aesthetic Standards ("Precision-Crafted UI")

- **Visual Style**: editorial-futuristic / Swiss precision. Calibrated surfaces,
  sharp contrast, rigorous typographic hierarchy, thin borders (`1px`), coherent
  spacing on a regular scale (e.g. multiples of 4px).
- **No "Fake Sci-Fi"**: avoid confused neon, unreadable glows, useless decorative
  animations or visual noise. Every graphic element must have a clear function.
- **Tactile Feedback and Clear States**: every interaction must have immediate
  feedback (hover, active, focus-visible, loading, error) and full keyboard
  navigability.
- **Centralised Design Tokens**: colours, spacings, radii, typography and
  transition timings must be defined in a single token system (no hardcoded
  values scattered through components).

---

## 4. Mandatory Repository Architecture

Keep this clean separation of layers:

```text
src/
├── kernel/        # OS core: Process Manager, Virtual Filesystem, Event Bus, Shortcuts, Persistence
├── shell/         # UI Shell: Workspace Stage, Command Bar, minimal Dock/Switcher, Notification/Toast
├── design/        # Design System: CSS/JS tokens, accessible UI primitives, light vector icons
├── apps/          # Independent native apps (each with manifest, isolated state and entry point)
└── shared/        # Types, pure utilities and shared constants
```

---

## 7. Distinctive Core Features (High Priority)

- **Live Module Piping**: modules expose reactive inputs/outputs that can be
  connected through the Event Bus.
- **Workspace Time-Travel**: the Kernel supports diff-based snapshots of
  state/VFS to move backwards and forwards in time.
- **Adaptive Intent Modes**: the Shell supports operating modes (`DEEP WORK`,
  `COMMAND / LAB`, `CANVAS`) with fluid transitions.
- **Contextual Action Halo**: selecting text, numbers or files triggers quick
  contextual actions without friction.
- **Linked Sessions**: multiple windows share a single workspace (VFS +
  settings) via `BroadcastChannel`, with no server. It is the only channel
  allowed between different Pi processes: the desktop (open modules, focus) stays
  per-window, and must remain so.

---

## 8. Open Philosophy, Universal Compatibility & Extensibility

- **100% Free and Modifiable**: the project is born to be open, readable and
  easily extensible by the community or by anyone who wants to customise it
  (license **AGPL-3.0-or-later**: open and reciprocal — whoever builds on top
  cannot close it — plus a clear guide for creating new modules/plugins).
- **Runs on Any Machine**: optimise for low memory, fast startup and constant
  performance even on dated PCs or screens without high refresh rates. If
  advanced browser/environment features are missing, use clean fallbacks without
  ever breaking the experience.
- **Easy SDK / Plugins**: adding a new module, command, theme or app must require
  the least possible boilerplate code, with well documented interfaces and clear
  extension points.

---

## 9. Evidence: look first, then speak

Every rule below cost a mistake on 7 December 2026 — a phone found four defects the
desk could not, and the desk invented three defects the phone did not have. The
project's claims are cheap to make and expensive to be wrong about, so the order is
always: measure, then say.

- **The proxy is not the thing.** A 390 px viewport in a desktop browser is not a
  phone. If an emulator or a real device is available, that is where the check runs;
  choosing the convenient approximation over the available truth is not a shortcut,
  it is a different question. The same applies to `display-mode`, safe areas,
  keyboards and fonts.
- **A green nobody watched fail is not a green.** Before trusting a test, remove the
  fix and watch it turn red. On that day the 288 px test passed with three real bugs
  in place, because it queried a class that does not exist and found nothing.
- **A check that finds nothing may be checking nothing.** A missing pane, absent
  selector or empty file must fail loudly, never return an empty list that reads as
  clean. The same rule as `why` answering "nothing depends on this": that answer has
  to be earned.
- **Numbers in prose rot.** Counts in the README are measured (`npm run
  readme:counts`, wired into `publish:check`) or they are absent. The front page
  advertised "7 languages" for days after the eighth shipped.
- **Hypotheses are written as hypotheses**, next to what would confirm or refute
  them, and what has not been read. The WebKit failure in the GitHub runner is one:
  the guess is fonts, nobody has seen the log.
- **A screenshot is evidence only if it is the screen.** Captures taken through a
  remote protocol can crop or rescale; a device's own framebuffer (`adb exec-out
  screencap`) shows what a person sees.
- **A link is a promise.** Relative links in the docs are resolved against the
  filesystem by `tests/docs-links.test.ts`: a deleted file must not stay cited.

None of this is about being careful in general. It is about the two specific
failures that keep happening here: believing a measurement that was never made, and
believing a green that was never seen red.
