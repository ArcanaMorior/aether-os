/**
 * AETHER SDK — the small public surface for modules and theme packs.
 *
 * A module only needs an app definition plus a mount function. Commands,
 * pipes, VFS access and the contextual halo come from AppContext. This file
 * adds validation and defaults; it deliberately contains no runtime state.
 */

import type { AppDefinition } from "@/kernel/apps";
import type { Glyph, ModuleCommand } from "@/shared/types";
import type { ThemePack } from "@/design/theme";
import { THEME_TOKEN_KEYS } from "@/design/theme";

export const AETHER_SDK_VERSION = "0.1.0";

const ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

export interface AppConfig {
  id: string;
  name: string;
  tagline: string;
  glyph: Glyph;
  keywords?: string[];
  /** Lazy entry point: `() => import("./index").then((m) => m.module)`. */
  load: AppDefinition["load"];
}

/** Validates a module definition and fills list-friendly defaults. */
export function defineApp(config: AppConfig): AppDefinition {
  if (!ID_PATTERN.test(config.id)) {
    throw new Error(`AETHER SDK: invalid app id "${config.id}" (use kebab-case, 2–32 chars)`);
  }
  if (!config.name.trim()) throw new Error("AETHER SDK: an app needs a name");
  if (typeof config.load !== "function") {
    throw new Error(`AETHER SDK: app "${config.id}" needs a lazy load function`);
  }
  return {
    ...config,
    tagline: config.tagline.trim(),
    keywords: [...(config.keywords ?? [])],
  };
}

/** A command registration helper with sensible defaults for the intent bar. */
export function defineCommand(command: ModuleCommand): ModuleCommand {
  if (!command.id.trim() || !command.title.trim()) {
    throw new Error("AETHER SDK: a command needs an id and a title");
  }
  return {
    ...command,
    group: command.group ?? "Extensions",
    priority: command.priority ?? 30,
  };
}

/** Validates a theme pack; tokens outside the public list are rejected loudly. */
export function defineTheme(pack: ThemePack): ThemePack {
  if (!ID_PATTERN.test(pack.id)) {
    throw new Error(`AETHER SDK: invalid theme id "${pack.id}"`);
  }
  const allowed = new Set<string>(THEME_TOKEN_KEYS);
  for (const appearance of ["dark", "light"] as const) {
    const map = pack[appearance];
    if (!map || typeof map !== "object") {
      throw new Error(`AETHER SDK: theme "${pack.id}" is missing its ${appearance} map`);
    }
    for (const token of Object.keys(map)) {
      if (!allowed.has(token)) {
        throw new Error(`AETHER SDK: theme "${pack.id}" uses unknown token ${token}`);
      }
    }
  }
  return pack;
}

export type { ThemePack } from "@/design/theme";
export type { AppContext, AppDefinition, AppModule } from "@/kernel/apps";
export type {
  Glyph,
  HaloAction,
  ModuleCommand,
  PipeEnvelope,
  PipeKind,
  PipePortDef,
  Settings,
  Widget,
} from "@/shared/types";
