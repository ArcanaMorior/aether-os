import type { AppDefinition } from "@/kernel/apps";
import type { Kernel } from "@/kernel/kernel";
import { defineApp } from "@/sdk";

const MODULES: AppDefinition[] = [
  {
    id: "notes",
    name: "Notes",
    tagline: "Markdown notes over the virtual filesystem",
    glyph: "notes",
    keywords: ["editor", "markdown", "write", "text", "journal"],
    load: () => import("@/apps/notes").then((module) => module.module),
  },
  {
    id: "files",
    name: "Files",
    tagline: "Explore and manage the workspace tree",
    glyph: "files",
    keywords: ["explorer", "browser", "data", "folder", "path"],
    load: () => import("@/apps/files").then((module) => module.module),
  },
  {
    id: "monitor",
    name: "Monitor",
    tagline: "Live processes, frame timing and bus telemetry",
    glyph: "monitor",
    keywords: ["system", "performance", "fps", "processes", "telemetry", "resources"],
    load: () => import("@/apps/monitor").then((module) => module.module),
  },
  {
    id: "terminal",
    name: "Terminal",
    tagline: "A real shell over the AETHER file system",
    glyph: "terminal",
    keywords: ["shell", "command", "cli", "console", "run"],
    load: () => import("@/apps/terminal").then((module) => module.module),
  },
  {
    id: "settings",
    name: "Settings",
    tagline: "Appearance, workspace and system information",
    glyph: "settings",
    keywords: ["config", "theme", "accent", "preferences", "reset"],
    load: () => import("@/apps/settings").then((module) => module.module),
  },
  {
    id: "lab",
    name: "Lab",
    tagline: "A commented reference module for building extensions",
    glyph: "spark",
    keywords: ["extension", "sdk", "example", "plugin", "develop", "template"],
    load: () => import("@/apps/lab").then((module) => module.module),
  },
];

export const APP_DEFINITIONS: AppDefinition[] = MODULES.map(defineApp);

export function registerApps(kernel: Kernel): void {
  for (const definition of APP_DEFINITIONS) kernel.registerApp(definition);
}
