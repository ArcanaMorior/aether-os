/**
 * Encryption at rest for the stored workspace.
 *
 * The threat model is narrow and honest: the bytes on this machine — an
 * IndexedDB entry, a synced profile folder, a backup — should be unreadable
 * without the passphrase. It does not protect a machine where the attacker can
 * run code in this origin while the workspace is unlocked; nothing in a browser
 * can.
 *
 * PBKDF2-SHA-256 with 210k iterations to stretch the passphrase, AES-GCM to
 * encrypt and authenticate in one pass, a fresh salt and IV per save.
 */

const ITERATIONS = 210_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MARKER = "aether:enc:1";

export interface EncryptedPayload {
  /** Discriminator so a plaintext payload is never mistaken for ciphertext. */
  v: 2;
  k: typeof MARKER;
  salt: string;
  iv: string;
  ct: string;
}

export function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EncryptedPayload>;
  return candidate.v === 2 && candidate.k === MARKER && typeof candidate.salt === "string" && typeof candidate.iv === "string" && typeof candidate.ct === "string";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptText(passphrase: string, plaintext: string): Promise<EncryptedPayload> {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(SALT_BYTES)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  const key = await deriveKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    v: 2,
    k: MARKER,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(cipher)),
  };
}

/**
 * Returns the plaintext, or null when the passphrase is wrong or the payload
 * was tampered with (GCM authentication fails for both, on purpose).
 */
export async function decryptText(passphrase: string, payload: EncryptedPayload): Promise<string | null> {
  try {
    const salt = fromBase64(payload.salt);
    const iv = fromBase64(payload.iv);
    const key = await deriveKey(passphrase, salt);
    const cipher = fromBase64(payload.ct);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
