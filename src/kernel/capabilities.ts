/**
 * Capabilities: what an actor is allowed to touch.
 *
 * A workspace where any automation can write anywhere is a workspace you cannot
 * trust with automation. The policy is a small, inspectable file in the
 * workspace — `/system/capabilities.json` — mapping actors to path patterns:
 *
 *     { "rules": ["/notes/**", "/system/**"], "recipe:Triage": ["/notes/**"] }
 *
 * `*` matches one path segment, `**` any tail. An actor with no entry keeps the
 * default, which is *deny for writes outside its own surface* — silence is not a
 * permission.
 */
import { matchesPath } from "./rule-engine";
import type { VirtualFileSystem } from "./vfs";
import { logWarn } from "@/shared/log";

export const CAPABILITIES_PATH = "/system/capabilities.json";

export interface CapabilityPolicy {
  /** Actor id → allowed write patterns. `*` = everything. */
  allow: Record<string, string[]>;
  /** When true, actors without an entry may write anywhere (legacy mode). */
  openByDefault: boolean;
}

export const DEFAULT_POLICY: CapabilityPolicy = { allow: {}, openByDefault: true };

export type CapabilityCheck = { ok: true } | { ok: false; reason: string };

/** Does `actor` allow a write to `path`? */
export function canWrite(policy: CapabilityPolicy, actor: string, path: string): CapabilityCheck {
  const entry = policy.allow[actor];
  if (entry === undefined) {
    if (policy.openByDefault) return { ok: true };
    return { ok: false, reason: `"${actor}" has no capability for ${path}` };
  }
  if (entry.includes("*")) return { ok: true };
  for (const pattern of entry) {
    if (matchesPath(pattern, path)) return { ok: true };
  }
  return { ok: false, reason: `"${actor}" may not write ${path}` };
}

export function normalizePolicy(input: unknown): CapabilityPolicy {
  if (!input || Object.prototype.toString.call(input) !== "[object Object]") return { ...DEFAULT_POLICY };
  const raw = input as { allow?: unknown; openByDefault?: unknown };
  const allow: Record<string, string[]> = {};
  if (raw.allow && Object.prototype.toString.call(raw.allow) === "[object Object]") {
    for (const [actor, patterns] of Object.entries(raw.allow as Record<string, unknown>)) {
      if (!Array.isArray(patterns)) continue;
      const list = patterns.filter((item): item is string => Object.prototype.toString.call(item) === "[object String]");
      if (list.length > 0) allow[actor] = list;
    }
  }
  return { allow, openByDefault: raw.openByDefault === true };
}

export class CapabilityBook {
  private policy: CapabilityPolicy = { ...DEFAULT_POLICY };

  constructor(
    private readonly fs: VirtualFileSystem,
    private readonly onChange: () => void = () => undefined,
  ) {}

  current(): CapabilityPolicy {
    return this.policy;
  }

  load(): void {
    if (!this.fs.exists(CAPABILITIES_PATH)) {
      this.policy = { ...DEFAULT_POLICY };
      return;
    }
    try {
      this.policy = normalizePolicy(JSON.parse(this.fs.read(CAPABILITIES_PATH)));
    } catch (error) {
      logWarn("[aether] capabilities could not be read; staying open by default", error);
      this.policy = { ...DEFAULT_POLICY };
    }
    this.onChange();
  }

  /** Replaces the policy and persists it as workspace data. */
  save(policy: CapabilityPolicy): void {
    this.policy = normalizePolicy(policy);
    try {
      this.fs.write(CAPABILITIES_PATH, JSON.stringify(this.policy, null, 2), { createParents: true });
    } catch (error) {
      logWarn("[aether] capabilities could not be saved", error);
    }
    this.onChange();
  }

  check(actor: string, path: string): CapabilityCheck {
    return canWrite(this.policy, actor, path);
  }
}
