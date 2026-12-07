/**
 * The device key: who this workspace can claim to be when something leaves it.
 *
 * A digest says the bytes did not change. A signature says who produced them —
 * and that difference is the whole point of a handoff: without it, anyone can
 * take a bundle, edit it, recompute the digest and present it as legitimate.
 *
 * ECDSA P-256, generated on first use, never leaves the profile, and the private
 * half is exported exactly once (to be re-imported for signing), so every export
 * is signed by the same key and the fingerprint someone wrote down out of band
 * keeps meaning the same thing.
 *
 * **The honest limit**, stated here because it is the kind of thing a security
 * policy must not hide: the private key lives in the profile's local storage in
 * the clear. The workspace's optional at-rest encryption does *not* cover it. A
 * local attacker who can read this browser profile can sign as you — a signature
 * protects the receiver from third parties, not you from your own machine.
 */
import type { KeyValueStore } from "@/shared/storage";
import { fingerprint, toBase64, type PublicKeyJwk } from "./signing";

const KEY = "aether.device-key.v1";

interface StoredDeviceKey {
  privateJwk: JsonWebKey;
  publicJwk: PublicKeyJwk;
  createdAt: number;
}

export interface DeviceKey {
  /** The public half, embedded in anything this device signs. */
  publicJwk: PublicKeyJwk;
  /** Short, comparable identity of the key: `3f2a 91bc …`. */
  fingerprint: string;
  /** base64 ECDSA P-256 signature over the payload. */
  sign: (payload: string) => Promise<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === "[object Object]";

function readStored(store: KeyValueStore | null): StoredDeviceKey | null {
  const raw = store?.read(KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const { privateJwk, publicJwk } = parsed;
    if (!isRecord(privateJwk) || !isRecord(publicJwk)) return null;
    if (privateJwk.kty !== "EC" || typeof privateJwk.d !== "string") return null;
    if (typeof publicJwk.x !== "string" || typeof publicJwk.y !== "string") return null;
    return {
      privateJwk: privateJwk as JsonWebKey,
      publicJwk: { kty: "EC", crv: "P-256", x: publicJwk.x, y: publicJwk.y },
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : 0,
    };
  } catch {
    return null;
  }
}

async function generate(store: KeyValueStore | null, now: number): Promise<StoredDeviceKey> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const { x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  if (typeof x !== "string" || typeof y !== "string") {
    throw new Error("AETHER: the generated key has no public point.");
  }
  const publicJwk: PublicKeyJwk = { kty: "EC", crv: "P-256", x, y };
  const stored: StoredDeviceKey = { privateJwk, publicJwk, createdAt: now };
  try {
    store?.write(KEY, JSON.stringify(stored));
  } catch {
    // A blocked storage costs a stable identity, not the ability to sign: the
    // key lives for this session and the next export gets a new one.
  }
  return stored;
}

/** Loads the device key, creating one on first use. */
export async function loadDeviceKey(
  store: KeyValueStore | null,
  now: number = Date.now(),
): Promise<DeviceKey> {
  const stored = readStored(store) ?? (await generate(store, now));
  const key = await crypto.subtle.importKey(
    "jwk",
    stored.privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const print = await fingerprint(stored.publicJwk);
  return {
    publicJwk: stored.publicJwk,
    fingerprint: print,
    sign: async (payload: string): Promise<string> => {
      const raw = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        new TextEncoder().encode(payload),
      );
      return toBase64(new Uint8Array(raw));
    },
  };
}

/** The fingerprint only, for a panel that shows it without signing anything. */
export async function deviceFingerprint(store: KeyValueStore | null): Promise<string> {
  const stored = readStored(store);
  if (!stored) {
    const created = await loadDeviceKey(store);
    return created.fingerprint;
  }
  return fingerprint(stored.publicJwk);
}
