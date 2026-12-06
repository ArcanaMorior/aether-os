/** Types for the bridge daemon, so the test and the client agree with it. */
export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  ms: number;
  killed?: boolean;
}

export interface BridgeOptions {
  token?: string;
  allowlist?: string;
  shell?: string;
  log?: (line: string) => void;
}

export interface Bridge {
  server: unknown;
  token: string;
  allowlist: string[];
  listen: (port?: number) => Promise<unknown>;
  close: () => Promise<void>;
}

export function tokenPath(home?: string): string;
export function ensureToken(path?: string): string;
export function parseAllowlist(value?: string): string[];
export function isAllowed(command: string, allowlist: string[]): boolean;
export function createBridge(options?: BridgeOptions): Bridge;
