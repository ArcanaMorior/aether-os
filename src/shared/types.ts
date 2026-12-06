/**
 * Cross-layer primitives. Nothing in this file may import from kernel, shell,
 * design or apps: every layer is allowed to depend on `shared`.
 */

export type ThemeMode = "system" | "dark" | "light";
export type ResolvedTheme = "dark" | "light";
export type Accent = "signal" | "cobalt" | "moss" | "amber";
export type Density = "comfortable" | "compact";
export type ToastTone = "info" | "success" | "warn" | "error";
export type WorkspaceMode = "deep" | "command" | "canvas";
export const WORKSPACE_MODES: readonly WorkspaceMode[] = ["deep", "command", "canvas"];

export interface Settings {
  theme: ThemeMode;
  accent: Accent;
  density: Density;
  /** User override on top of `prefers-reduced-motion`. */
  reduceMotion: boolean;
  mode: WorkspaceMode;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  accent: "signal",
  density: "comfortable",
  reduceMotion: false,
  mode: "command",
};

export type ProcessState = "active" | "background";

export interface ProcessRecord {
  /** A process is one module instance; one instance per app. */
  appId: string;
  name: string;
  glyph: Glyph;
  state: ProcessState;
  params: Record<string, string>;
  startedAt: number;
  lastFocusedAt: number;
}

export type FsChangeType = "create" | "update" | "delete" | "move";

export interface FsChange {
  type: FsChangeType;
  path: string;
  /** Present for create/update/move (destination node). */
  node?: VfsNodeShallow;
  from?: string;
}

export interface VfsNodeShallow {
  id: string;
  kind: "file" | "dir";
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface HistorySummary {
  id: string;
  at: number;
  label: string;
  kind: "seed" | "create" | "update" | "delete" | "move" | "settings" | "mixed";
}

export type Glyph =
  | "notes"
  | "files"
  | "monitor"
  | "terminal"
  | "settings"
  | "spark"
  | "check";

export interface Widget {
  id: string;
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "accent" | "warn";
}

/* ——— Live module piping ——————————————————————————————— */

export type PipeKind = "text" | "number" | "json" | "path" | "log";

export interface PipePortDef {
  /** Stable within an app, e.g. "selection". */
  id: string;
  name: string;
  kind: PipeKind;
  description?: string;
}

export interface PipePort extends PipePortDef {
  key: string;
  appId: string;
  appName: string;
  direction: "out" | "in";
}

export interface PipeEnvelope {
  kind: PipeKind;
  value: unknown;
  preview: string;
  fromApp: string;
  fromPort: string;
  at: number;
}

export interface PipeLink {
  id: string;
  from: string;
  to: string;
  createdAt: number;
  lastAt: number | null;
  lastPreview: string;
  /** Operator chain applied on delivery, e.g. `first:3 | grep:todo`. */
  transform: string;
  /** Set when the last envelope was dropped by an operator. */
  filtered?: boolean;
}

export interface PipeState {
  outputs: PipePort[];
  inputs: PipePort[];
  links: PipeLink[];
}

/* ——— Contextual action halo ————————————————————————— */

export type HaloKind = "text" | "number" | "path" | "json";

export interface HaloAnchor {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface HaloAction {
  id: string;
  label: string;
  glyph?: string;
  run: (text: string) => void | Promise<void>;
}

export interface HaloRequest {
  text: string;
  kind: HaloKind;
  anchor?: HaloAnchor;
  source?: string;
  actions?: HaloAction[];
}

export type IntentGroup =
  | "Modules"
  | "Create"
  | "Workspace"
  | "Appearance"
  | "Files"
  | "Processes"
  | "Extensions"
  | "System";

/**
 * A command contributed by a module. The shell prefixes its id with the module
 * namespace, so `id: "save"` in module `lab` becomes `module:lab:save`.
 */
export interface ModuleCommand {
  id: string;
  title: string;
  detail?: string;
  group?: IntentGroup;
  keywords?: string[];
  glyph?: string;
  shortcut?: string;
  prefix?: string;
  priority?: number;
  run: (arg: string) => void | Promise<void>;
}

export interface AppSummary {
  id: string;
  name: string;
  tagline: string;
  glyph: Glyph;
}
