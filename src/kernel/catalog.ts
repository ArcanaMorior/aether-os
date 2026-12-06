/**
 * A catalog: what a publisher offers, and what changing would mean.
 *
 * Discovery without a server: the catalog is a JSON file at a URL the operator
 * chooses. Updating is never silent — the plan shows the capability *delta*, so
 * "version 1.2.0" cannot quietly become "and now it reads your whole disk".
 */
import type { ModuleCapabilities, InstalledModule } from "./modules";

export interface CatalogEntry {
  id: string;
  name: string;
  url: string;
  version?: string;
  digest?: string;
  capabilities?: ModuleCapabilities;
}

export interface Catalog {
  name?: string;
  modules: CatalogEntry[];
}

export type CatalogParse = { ok: true; catalog: Catalog } | { ok: false; error: string };

const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === "[object String]";

export function parseCatalog(raw: string): CatalogParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The catalog is not valid JSON." };
  }
  if (!parsed || Object.prototype.toString.call(parsed) !== "[object Object]") {
    return { ok: false, error: "The catalog must be an object." };
  }
  const candidate = parsed as { name?: unknown; modules?: unknown };
  if (!Array.isArray(candidate.modules)) return { ok: false, error: "The catalog needs a `modules` array." };

  const modules: CatalogEntry[] = [];
  for (const item of candidate.modules as Array<Record<string, unknown>>) {
    if (!item || !isText(item.id) || !isText(item.name) || !isText(item.url)) continue;
    modules.push({
      id: item.id,
      name: item.name,
      url: item.url,
      version: isText(item.version) ? item.version : undefined,
      digest: isText(item.digest) ? item.digest : undefined,
      capabilities: (item.capabilities as ModuleCapabilities | undefined) ?? undefined,
    });
  }
  if (modules.length === 0) return { ok: false, error: "The catalog lists no usable module." };
  return { ok: true, catalog: { name: isText(candidate.name) ? candidate.name : undefined, modules } };
}

export interface CapabilityDelta {
  added: string[];
  removed: string[];
}

/** What a capability map gains and loses. `[]` means "same grant". */
export function deltaCapabilities(before: ModuleCapabilities | undefined, after: ModuleCapabilities | undefined): CapabilityDelta {
  const flatten = (capabilities: ModuleCapabilities | undefined): Set<string> => {
    const out = new Set<string>();
    for (const pattern of capabilities?.fsRead ?? []) out.add(`read ${pattern}`);
    for (const pattern of capabilities?.fsWrite ?? []) out.add(`write ${pattern}`);
    if (capabilities?.pipes) out.add("pipes");
    if (capabilities?.commands) out.add("commands");
    return out;
  };
  const from = flatten(before);
  const to = flatten(after);
  return {
    added: [...to].filter((item) => !from.has(item)),
    removed: [...from].filter((item) => !to.has(item)),
  };
}

export interface UpdateCandidate {
  id: string;
  name: string;
  url: string;
  from: string;
  to: string;
  delta: CapabilityDelta;
}

/** What the catalog offers that is newer than what is installed. */
export function planUpdates(catalog: Catalog, installed: InstalledModule[]): UpdateCandidate[] {
  const out: UpdateCandidate[] = [];
  for (const entry of catalog.modules) {
    const current = installed.find((module) => module.manifest.id === entry.id);
    if (!current) continue;
    const from = current.manifest.version ?? "0.0.0";
    const to = entry.version ?? "0.0.0";
    // Without a version, the entry is offered only when it declares a digest —
    // there is nothing else to compare against.
    const newer = entry.version ? to !== from : Boolean(entry.digest && entry.digest !== current.manifest.version);
    if (!newer) continue;
    out.push({
      id: entry.id,
      name: entry.name,
      url: entry.url,
      from,
      to,
      delta: deltaCapabilities(current.manifest.capabilities, entry.capabilities),
    });
  }
  return out;
}
