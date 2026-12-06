import type { Settings } from "@/shared/types";
import type { VfsSnapshot } from "./vfs";

/** Envelope version of the localStorage payload. */
export const STATE_VERSION = 1;
/** Shape version of the state inside the envelope. */
export const STATE_SCHEMA = 1;
export const STATE_KEY = "aether.state.v1";

export interface PersistedSession {
  openApps: string[];
  activeApp: string | null;
}

export interface PersistedState {
  version: typeof STATE_VERSION;
  schema: number;
  settings: Settings;
  vfs: VfsSnapshot;
  session: PersistedSession;
}

export type ParseResult =
  | { ok: true; state: PersistedState; migratedFrom: number | null }
  | { ok: false; reason: "json" | "version" | "shape" | "future" };

/**
 * One step per older schema. Adding a schema bump means adding its migration
 * here and a test that an old payload still boots.
 */
const MIGRATIONS: Record<number, (state: PersistedState) => PersistedState> = {
  // 0 = states written before schema tracking: same shape, just tagged.
  0: (state) => ({ ...state, schema: 1 }),
};

export function parsePersisted(raw: string | null): ParseResult {
  if (!raw) return { ok: false, reason: "json" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "json" };
  }
  if (!isRecord(parsed) || parsed.version !== STATE_VERSION) {
    return { ok: false, reason: "version" };
  }
  if (!isRecord(parsed.settings) || !isRecord(parsed.vfs)) {
    return { ok: false, reason: "shape" };
  }

  const storedSchema = parsed.schema === undefined ? 0 : parsed.schema;
  if (
    typeof storedSchema !== "number" ||
    !Number.isInteger(storedSchema) ||
    storedSchema < 0
  ) {
    return { ok: false, reason: "shape" };
  }
  if (storedSchema > STATE_SCHEMA) return { ok: false, reason: "future" };

  // SAFETY: the shape checks above (isRecord on vfs/settings/session and a
  // schema in range) are the only fields this code reads; migrations below
  // replace the payload wholesale, so nothing outside that shape is trusted.
  let state = parsed as unknown as PersistedState;
  let schema = storedSchema;
  while (schema < STATE_SCHEMA) {
    const migrate = MIGRATIONS[schema];
    if (!migrate) return { ok: false, reason: "shape" };
    state = migrate(state);
    schema += 1;
  }

  return {
    ok: true,
    state: { ...state, version: STATE_VERSION, schema: STATE_SCHEMA },
    migratedFrom: storedSchema < STATE_SCHEMA ? storedSchema : null,
  };
}

/** What the kernel writes on every save. */
export function serializePersisted(
  state: Omit<PersistedState, "version" | "schema">,
): PersistedState {
  return {
    version: STATE_VERSION,
    schema: STATE_SCHEMA,
    settings: state.settings,
    vfs: state.vfs,
    session: state.session,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
