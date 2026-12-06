/**
 * Who this workspace belongs to.
 *
 * No account, no sign-in: a stable device id and a human name, kept next to the
 * workspace. It exists so an exported bundle can say where it came from, and so
 * two linked windows can tell each other apart in a toast instead of saying
 * "another session".
 */
import type { KeyValueStore } from "@/shared/storage";

const KEY = "aether.identity.v1";

export interface DeviceIdentity {
  id: string;
  name: string;
  createdAt: number;
}

function randomId(): string {
  if ("randomUUID" in crypto) return crypto.randomUUID();
  return `dev_${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultDeviceName(id: string): string {
  return `AETHER ${id.replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase() || "DEV"}`;
}

const isText = (value: unknown): value is string => Object.prototype.toString.call(value) === "[object String]";
const isCount = (value: unknown): value is number => Object.prototype.toString.call(value) === "[object Number]";

function sanitizeName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\u0000-\u001f<>]/g, "").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 48) : fallback;
}

/** Reads the identity, creating and persisting one on first run. */
export function loadIdentity(store: KeyValueStore | null): DeviceIdentity {
  const raw = store?.read(KEY) ?? null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<DeviceIdentity>;
      if (isText(parsed.id) && parsed.id.length > 0) {
        return {
          id: parsed.id,
          name: sanitizeName(parsed.name ?? "", defaultDeviceName(parsed.id)),
          createdAt: isCount(parsed.createdAt) ? parsed.createdAt : Date.now(),
        };
      }
    } catch {
      // A corrupt identity is not worth a broken boot: fall through and renew it.
    }
  }
  const id = randomId();
  const identity: DeviceIdentity = { id, name: defaultDeviceName(id), createdAt: Date.now() };
  store?.write(KEY, JSON.stringify(identity));
  return identity;
}

export function saveIdentity(store: KeyValueStore | null, patch: Partial<DeviceIdentity>): DeviceIdentity {
  const current = loadIdentity(store);
  const next: DeviceIdentity = {
    id: current.id,
    name: sanitizeName(patch.name ?? current.name, defaultDeviceName(current.id)),
    createdAt: current.createdAt,
  };
  store?.write(KEY, JSON.stringify(next));
  return next;
}
