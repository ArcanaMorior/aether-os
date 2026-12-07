/**
 * Portable workspace bundles.
 *
 * There is no server here, so "sharing" means an artifact: a JSON file that
 * carries the workspace plus who made it, when, and a SHA-256 digest over the
 * payload. Opening one verifies the digest before anything is imported, so a
 * truncated file, a hand-edited one or a corrupted download is refused instead
 * of silently becoming your workspace.
 *
 * It is a snapshot, not a shared live history: the bundle carries the labels of
 * recent changes as provenance, and the receiver's own timeline starts fresh.
 */

import { verifyModule, type PublicKeyJwk } from "./signing";

export const BUNDLE_FORMAT = "aether.bundle/1";
const MAX_BUNDLE_BYTES = 8_000_000;

/** The only shapes a bundle payload may contain, so validation is typed. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface DeviceIdentity {
  id: string;
  name: string;
}

export interface BundleOrigin extends DeviceIdentity {
  app: string;
  createdAt: number;
}

/**
 * Who produced the bundle. The digest proves the bytes were not changed; this
 * proves which key signed them, so a receiver can compare the fingerprint with
 * the one they were given out of band.
 */
export interface BundleSignature {
  alg: "ES256";
  /** The signer's public key, embedded so the check is self-contained. */
  key: PublicKeyJwk;
  /** base64 ECDSA P-256 signature over the canonical payload. */
  sig: string;
  /** Short, comparable identity of `key`. */
  fingerprint: string;
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  createdAt: number;
  origin: BundleOrigin;
  counts: { files: number; dirs: number };
  /** What the sender was working on, and the labels of the last few changes. */
  provenance: { label: string; recent: string[] };
  digest: string;
  /** Absent on artifacts exported before signing existed, and by older builds. */
  signature?: BundleSignature;
}

export interface Bundle {
  manifest: BundleManifest;
  state: JsonValue;
}

export type BundleRead =
  | { ok: true; bundle: Bundle; signed: boolean; fingerprint?: string }
  | { ok: false; reason: "json" | "shape" | "version" | "digest" | "size" | "signature" };

/** Key-sorted JSON, so the digest does not depend on property order. */
export function canonicalJson(value: JsonValue): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (value instanceof Object) {
    const entries = Object.entries(value).sort(([a], [b]) => {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    });
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function digestOf(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface BundleStateShape {
  vfs?: { nodes?: Array<{ kind?: string }> };
}

function countNodes(state: JsonValue): { files: number; dirs: number } {
  const nodes = (state as BundleStateShape).vfs?.nodes;
  if (!Array.isArray(nodes)) return { files: 0, dirs: 0 };
  let files = 0;
  let dirs = 0;
  for (const node of nodes) {
    if (node.kind === "dir") dirs += 1;
    else files += 1;
  }
  return { files, dirs };
}

export interface CreateBundleInput {
  state: JsonValue;
  identity: DeviceIdentity;
  appVersion: string;
  label?: string;
  recent?: string[];
  /**
   * Signs the canonical payload. Optional on purpose: the kernel does not know
   * where a key lives, and a bundle without a signature is still a valid,
   * digest-verified artifact — it simply cannot say who made it.
   */
  signer?: (payload: string) => Promise<{ key: PublicKeyJwk; sig: string; fingerprint: string }>;
}

export async function createBundle(input: CreateBundleInput): Promise<string> {
  const payload = canonicalJson(input.state);
  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    createdAt: Date.now(),
    origin: {
      id: input.identity.id,
      name: input.identity.name,
      app: input.appVersion,
      createdAt: Date.now(),
    },
    counts: countNodes(input.state),
    provenance: { label: input.label ?? "Workspace", recent: (input.recent ?? []).slice(0, 8) },
    digest: await digestOf(payload),
  };
  if (input.signer) {
    const signed = await input.signer(payload);
    manifest.signature = { alg: "ES256", ...signed };
  }
  const bundle: Bundle = { manifest, state: JSON.parse(payload) };
  return JSON.stringify(bundle, null, 2);
}

/** Reads and verifies a bundle. Nothing is trusted until the digest matches. */
const TAG = (value: unknown): string => Object.prototype.toString.call(value);

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return TAG(value) === "[object Object]";
}

function isString(value: JsonValue | undefined): value is string {
  return TAG(value) === "[object String]";
}

export async function readBundle(raw: string): Promise<BundleRead> {
  if (new TextEncoder().encode(raw).length > MAX_BUNDLE_BYTES) return { ok: false, reason: "size" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "json" };
  }
  if (!isRecord(parsed)) return { ok: false, reason: "shape" };
  const manifest = parsed.manifest;
  if (!isRecord(manifest)) return { ok: false, reason: "shape" };
  if (manifest.format !== BUNDLE_FORMAT) return { ok: false, reason: "version" };
  if (parsed.state === undefined) return { ok: false, reason: "shape" };
  const origin = manifest.origin;
  if (!isRecord(origin) || !isString(origin.id) || !isString(origin.name)) {
    return { ok: false, reason: "shape" };
  }
  if (!isString(manifest.digest)) return { ok: false, reason: "shape" };

  const state = parsed.state as JsonValue;
  const payload = canonicalJson(state);
  const digest = await digestOf(payload);
  if (digest !== manifest.digest) return { ok: false, reason: "digest" };

  const signature = manifest.signature;
  if (signature === undefined) {
    // A valid artifact that cannot claim an author. Saying so is the point.
    return { ok: true, bundle: { manifest: manifest as unknown as BundleManifest, state }, signed: false };
  }
  if (!isRecord(signature) || !isString(signature.sig) || !isRecord(signature.key)) {
    return { ok: false, reason: "signature" };
  }
  const verified = await verifyModule(payload, {
    key: signature.key as unknown as PublicKeyJwk,
    sig: signature.sig,
  });
  if (!verified.ok) return { ok: false, reason: "signature" };
  return {
    ok: true,
    bundle: { manifest: manifest as unknown as BundleManifest, state },
    signed: true,
    fingerprint: verified.fingerprint ?? "",
  };
}

/** A stable, filesystem-safe name for the exported artifact. */
export function bundleFileName(identity: DeviceIdentity, at: number = Date.now()): string {
  const stamp = new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const who = identity.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "aether";
  return `${who}-${stamp}.aether.json`;
}
