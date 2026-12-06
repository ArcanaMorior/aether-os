/**
 * Capability helpers for modules: the human summary and the checks.
 *
 * Split from `modules.ts` so the kernel's entry chunk carries only what boot
 * needs (parse + registry); the summary and the checks are used by the panel and
 * the loader, both lazy.
 */
import { matchesPath } from "./rule-engine";
import type { ModuleCapabilities, ModuleManifest } from "./modules";

/** Human summary of what a module asked for, before anyone installs it. */
export function describeCapabilities(capabilities: ModuleCapabilities | undefined): string[] {
  const out: string[] = [];
  const read = capabilities?.fsRead ?? [];
  const write = capabilities?.fsWrite ?? [];
  out.push(read.length > 0 ? `read ${read.join(", ")}` : "read: nothing");
  out.push(write.length > 0 ? `write ${write.join(", ")}` : "write: nothing");
  if (capabilities?.pipes) out.push("pipes");
  if (capabilities?.commands) out.push("commands");
  return out;
}

export interface CapabilityDecision {
  ok: boolean;
  reason?: string;
}

export function checkRead(manifest: ModuleManifest, path: string): CapabilityDecision {
  const list = manifest.capabilities?.fsRead ?? [];
  if (list.includes("*")) return { ok: true };
  if (list.some((pattern) => matchesPath(pattern, path))) return { ok: true };
  return { ok: false, reason: `${manifest.name} may not read ${path}` };
}

export function checkWrite(manifest: ModuleManifest, path: string): CapabilityDecision {
  const list = manifest.capabilities?.fsWrite ?? [];
  if (list.includes("*")) return { ok: true };
  if (list.some((pattern) => matchesPath(pattern, path))) return { ok: true };
  return { ok: false, reason: `${manifest.name} may not write ${path}` };
}

