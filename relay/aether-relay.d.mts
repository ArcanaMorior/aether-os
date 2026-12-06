/** Types for the relay daemon, so the test and the docs agree with it. */
import type { Server } from "node:http";

export interface RelayOptions {
  token?: string;
  log?: (line: string) => void;
}

export interface Relay {
  server: Server;
  rooms: Map<string, Set<unknown>>;
  listen: (port?: number) => Promise<unknown>;
  close: () => Promise<void>;
}

export function createRelay(options?: RelayOptions): Relay;
