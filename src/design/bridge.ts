/**
 * Client for the local bridge.
 *
 * The browser half of a deliberately boring protocol: a bearer token the
 * operator pastes once, a single `POST /exec`, no streaming, no other endpoint.
 * The token lives in the workspace's own storage and is sent to 127.0.0.1 only.
 */
import { logWarn } from "@/shared/log";

const TOKEN_KEY = "aether.bridge.token";
const PORT_KEY = "aether.bridge.port";
const DEFAULT_PORT = 7788;

export interface BridgeState {
  available: boolean;
  paired: boolean;
  port: number;
  commands: number;
}

export interface BridgeResult {
  code: number;
  stdout: string;
  stderr: string;
  ms: number;
}

function store(): Storage | null {
  try {
    return "localStorage" in globalThis ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function bridgeToken(): string {
  return store()?.getItem(TOKEN_KEY)?.trim() ?? "";
}

export function bridgePort(): number {
  const raw = Number.parseInt(store()?.getItem(PORT_KEY) ?? "", 10);
  return Number.isFinite(raw) && raw > 0 && raw < 65536 ? raw : DEFAULT_PORT;
}

export function pairBridge(token: string, port = DEFAULT_PORT): boolean {
  const trimmed = token.trim();
  if (trimmed.length < 16) return false;
  store()?.setItem(TOKEN_KEY, trimmed);
  store()?.setItem(PORT_KEY, String(port));
  return true;
}

export function unpairBridge(): void {
  store()?.removeItem(TOKEN_KEY);
  store()?.removeItem(PORT_KEY);
}

/** Probes `/health`. Never throws: a missing bridge is a normal state. */
export async function bridgeState(timeoutMs = 900): Promise<BridgeState> {
  const port = bridgePort();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: controller.signal });
    if (!response.ok) return { available: false, paired: bridgeToken().length > 0, port, commands: 0 };
    const body = (await response.json()) as { commands?: number };
    return { available: true, paired: bridgeToken().length > 0, port, commands: body.commands ?? 0 };
  } catch {
    return { available: false, paired: bridgeToken().length > 0, port, commands: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs one allowed binary with arguments. The values are sent as an array: no
 * string is ever assembled, so a file name can never become a command.
 */
export async function bridgeExec(
  bin: string,
  args: string[] = [],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ ok: true; result: BridgeResult } | { ok: false; error: string }> {
  const token = bridgeToken();
  if (!token) return { ok: false, error: "The bridge is not paired." };
  try {
    const response = await fetch(`http://127.0.0.1:${bridgePort()}/exec`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ bin, args, cwd: options.cwd, timeoutMs: options.timeoutMs }),
    });
    if (response.status === 401) return { ok: false, error: "The bridge refused the token." };
    if (response.status === 403) return { ok: false, error: "That binary is not allowed by the bridge." };
    if (!response.ok) return { ok: false, error: `The bridge answered ${response.status}.` };
    return { ok: true, result: (await response.json()) as BridgeResult };
  } catch (error) {
    logWarn("[aether] bridge request failed", error);
    return { ok: false, error: "The bridge is not running." };
  }
}
