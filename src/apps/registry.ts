import type { AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import { defineApp } from "@/sdk";
import { t } from "@/shared/i18n";

const MODULES: AppDefinition[] = [
  {
    id: "notes",
    name: "Notes",
    tagline: "Markdown notes over the virtual filesystem",
    glyph: "notes",
    keywords: ["editor", "markdown", "write", "text", "journal", "nota", "appunti", "scrivi"],
    load: () => import("@/apps/notes").then((module) => module.module),
  },
  {
    id: "files",
    name: "Files",
    tagline: "Explore and manage the workspace tree",
    glyph: "files",
    keywords: ["explorer", "browser", "data", "folder", "path", "file", "cartella", "percorso"],
    load: () => import("@/apps/files").then((module) => module.module),
  },
  {
    id: "monitor",
    name: "Monitor",
    tagline: "Live processes, frame timing and bus telemetry",
    glyph: "monitor",
    keywords: ["system", "performance", "fps", "processes", "telemetry", "resources", "monitor", "prestazioni"],
    load: () => import("@/apps/monitor").then((module) => module.module),
  },
  {
    id: "terminal",
    name: "Terminal",
    tagline: "A real shell over the AETHER file system",
    glyph: "terminal",
    keywords: ["shell", "command", "cli", "console", "run", "terminale", "comando"],
    load: () => import("@/apps/terminal").then((module) => module.module),
  },
  {
    id: "settings",
    name: "Settings",
    tagline: "Appearance, workspace and system information",
    glyph: "settings",
    keywords: ["config", "theme", "accent", "preferences", "reset", "impostazioni", "tema"],
    load: () => import("@/apps/settings").then((module) => module.module),
  },
  {
    id: "lab",
    name: "Lab",
    tagline: "A commented reference module for building extensions",
    glyph: "spark",
    keywords: ["extension", "sdk", "example", "plugin", "develop", "template", "lab", "estensione"],
    load: () => import("@/apps/lab").then((module) => module.module),
  },
  {
    id: "digest",
    name: "Digest",
    tagline: "Every task in the workspace, ticked where it is read.",
    glyph: "check",
    keywords: ["todo", "tasks", "checklist", "digest", "review", "open items"],
    load: () => import("@/apps/digest").then((m) => m.module),
  },
];

export const APP_DEFINITIONS: AppDefinition[] = MODULES.map(defineApp);

export function registerApps(kernel: Kernel): void {
  for (const definition of APP_DEFINITIONS) {
    kernel.registerApp({
      ...definition,
      name: t(definition.name),
      tagline: t(definition.tagline),
    });
  }
}
