/**
 * Module signatures.
 *
 * A digest proves a file did not change; a signature proves **who** published it.
 * The signature covers the module body (everything after the header comment), so
 * the manifest can change without invalidating it, and it is ECDSA P-256 with
 * SHA-256 — available in every browser this app targets, with no dependency.
 *
 * Trust is a separate decision: a valid signature says "this key signed this
 * code", not "this key is yours". `/system/trust.json` holds the keys the
 * operator accepted, and the panel shows the fingerprint either way.
 */
export interface PublicKeyJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

export interface ModuleSignature {
  /** The signer's public key, embedded so the check is self-contained. */
  key: PublicKeyJwk;
  /** base64 ECDSA signature over the module body. */
  sig: string;
  /** Optional human label the signer wants shown. */
  name?: string;
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  fingerprint?: string;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === "[object String]";

function isValidJwk(value: Partial<PublicKeyJwk> | null | undefined): value is PublicKeyJwk {
  if (!value) return false;
  return value.kty === "EC" && value.crv === "P-256" && isText(value.x) && isText(value.y);
}

/** A short, stable identity for a key: what a person can compare out of band. */
export async function fingerprint(jwk: PublicKeyJwk): Promise<string> {
  const material = new TextEncoder().encode(`p256:${jwk.x}:${jwk.y}`);
  const digest = await crypto.subtle.digest("SHA-256", material);
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{4})(?=.)/g, "$1 ");
}

async function keyForVerify(jwk: PublicKeyJwk): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
}

/** Verifies a module body against the signature in its header. */
export async function verifyModule(body: string, signature: Partial<ModuleSignature> | null): Promise<VerifyResult> {
  if (!signature || Object.prototype.toString.call(signature) !== "[object Object]") {
    return { ok: false, reason: "The module is not signed." };
  }
  if (!isValidJwk(signature.key)) return { ok: false, reason: "The signature has no usable key." };
  if (!isText(signature.sig) || signature.sig.length === 0) {
    return { ok: false, reason: "The signature is empty." };
  }
  const candidate = signature as ModuleSignature;

  const print = await fingerprint(candidate.key);
  try {
    const key = await keyForVerify(candidate.key);
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      fromBase64(candidate.sig),
      new TextEncoder().encode(body),
    );
    return valid ? { ok: true, fingerprint: print } : { ok: false, reason: "The signature does not match the code.", fingerprint: print };
  } catch (error) {
    return { ok: false, reason: `Could not verify: ${(error as Error).message}`, fingerprint: print };
  }
}

/** Generates a key pair and signs a body: used by tooling and by the tests. */
export async function signBody(body: string): Promise<ModuleSignature> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as PublicKeyJwk;
  const raw = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(body),
  );
  return {
    key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
    sig: toBase64(new Uint8Array(raw)),
  };
}
