#!/usr/bin/env node
/**
 * AETHER relay — the smallest thing that lets two machines share one workspace.
 *
 * No dependencies, no state: it is a room with a fan-out. Sessions publish their
 * own ops (the same LinkMessage protocol the BroadcastChannel path uses) and read
 * everyone else's through Server-Sent Events.
 *
 *   GET  /events?room=ID&token=SECRET   → SSE stream of peer messages
 *   POST /publish?room=ID&token=SECRET  → broadcast a message body to that room
 *   GET  /health                        → what rooms exist, how many peers
 *
 * What it does not do: store anything, merge anything, or look at the content.
 * The kernel already merges; the relay only carries bytes between machines. The
 * stream is plaintext, so it belongs on a LAN or behind TLS.
 */
import { createServer } from "node:http";

const VERSION = "0.1.0";
const DEFAULT_PORT = 7701;
const MAX_BODY = 2_000_000;

export function createRelay(options = {}) {
  const token = options.token ?? process.env.AETHER_RELAY_TOKEN ?? "";
  /** room → set of SSE response streams */
  const rooms = new Map();
  // pi-lens-ignore: no-console-except-error-js -- the caller decides where logs go
  const log = options.log ?? (() => undefined);

  /**
   * CORS is not a courtesy: a relay that answers `*` lets any site subscribe to a
   * room. Only localhost origins are answered, and only by echoing them back.
   */
  const allowOrigin = (origin) =>
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : null;

  const authorised = (url) => {
    if (!token) return true; // an open relay is a decision, made by not setting one
    const given = url.searchParams.get("token") ?? "";
    return given === token;
  };

  const fanOut = (room, payload) => {
    const peers = rooms.get(room);
    if (!peers) return 0;
    let sent = 0;
    for (const response of peers) {
      try {
        response.write(`data: ${payload}\n\n`);
        sent += 1;
      } catch {
        peers.delete(response);
      }
    }
    return sent;
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    const room = url.searchParams.get("room") ?? "";

    if (url.pathname === "/health") {
      const peers = [...rooms.values()].reduce((total, set) => total + set.size, 0);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true, relay: VERSION, rooms: rooms.size, peers }));
      return;
    }

    if (!room) {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "missing room" }));
      return;
    }
    if (!authorised(url)) {
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }

    if (url.pathname === "/events" && request.method === "GET") {
      const origin = allowOrigin(request.headers.origin);
      if (!origin) {
        response.writeHead(403, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "origin not allowed" }));
        return;
      }
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": origin,
        Vary: "Origin",
      });
      response.write(": connected\n\n");
      const peers = rooms.get(room) ?? new Set();
      peers.add(response);
      rooms.set(room, peers);
      log(`[join] ${room} (${peers.size})`);
      request.on("close", () => {
        peers.delete(response);
        if (peers.size === 0) rooms.delete(room);
        log(`[leave] ${room} (${peers.size})`);
      });
      return;
    }

    if (url.pathname === "/publish" && request.method === "POST") {
      const origin = allowOrigin(request.headers.origin);
      if (!origin) {
        // A tab from another site must not drive the relay.
        response.writeHead(403, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "origin not allowed" }));
        return;
      }
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > MAX_BODY) {
          response.writeHead(413);
          response.end();
          return;
        }
      }
      const delivered = fanOut(room, body);
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": origin,
        Vary: "Origin",
      });
      response.end(JSON.stringify({ ok: true, delivered }));
      return;
    }

    if (request.method === "OPTIONS") {
      response.writeHead(204, {
        "Access-Control-Allow-Origin": allowOrigin(request.headers.origin) ?? "null",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type",
      });
      response.end();
      return;
    }

    response.writeHead(404);
    response.end();
  });

  return {
    server,
    rooms,
    listen: (port = DEFAULT_PORT) =>
      new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server.address()))),
    // Open SSE streams keep the server alive; closing the relay must end them.
    close: () =>
      new Promise((resolve) => {
        for (const peers of rooms.values()) {
          for (const response of peers) {
            try {
              response.end();
            } catch {
              /* already gone */
            }
          }
        }
        rooms.clear();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const port = Number(process.env.AETHER_RELAY_PORT ?? DEFAULT_PORT);
  const relay = createRelay({
    // pi-lens-ignore: no-console-except-error-js -- a daemon's stdout is its interface
    log: (line) => console.log(line),
  });
  await relay.listen(port);
  // pi-lens-ignore: no-console-except-error-js -- startup report for the operator
  console.log(`aether-relay ${VERSION} on http://127.0.0.1:${port}`);
  // pi-lens-ignore: no-console-except-error-js -- startup report for the operator
  console.log(`token: ${process.env.AETHER_RELAY_TOKEN ? "set" : "open (no AETHER_RELAY_TOKEN)"}`);
}
