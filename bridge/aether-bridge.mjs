#!/usr/bin/env node
/**
 * AETHER bridge — the only part of this system that leaves the tab.
 *
 * It runs on 127.0.0.1, speaks HTTP, and does one thing: run a shell command
 * that the *operator* has explicitly allowed. The security model is deliberately
 * boring:
 *
 *   1. it binds loopback only;
 *   2. every /exec needs a bearer token from ~/.aether/bridge-token (0600);
 *   3. commands are refused unless AETHER_BRIDGE_ALLOW matches them;
 *   4. CORS answers only localhost origins;
 *   5. every command is logged with its exit code and duration.
 *
 * No token file, no allowlist, no bridge: it starts and refuses everything.
 * That is the intended default.
 */
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

const VERSION = "0.1.0";
const DEFAULT_PORT = 7788;
const MAX_BODY = 64 * 1024;
const DEFAULT_TIMEOUT = 20_000;

export function tokenPath(home = homedir()) {
  return join(home, ".aether", "bridge-token");
}

/** Reads the token, creating a 32-byte one on first run (0600). */
export function ensureToken(path = tokenPath()) {
  if (process.env.AETHER_BRIDGE_TOKEN) return process.env.AETHER_BRIDGE_TOKEN.trim();
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const token = randomBytes(32).toString("hex");
  mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return token;
}

function localOrigin(origin) {
  if (!origin) return false;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
  const headers = { Vary: "Origin" };
  if (localOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "authorization, content-type";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  }
  return headers;
}

/**
 * The allowlist is a list of **binaries**, comma separated: `git, ls, cat`.
 * Nothing else. There is no shell anywhere in this daemon, so a file name, a
 * tag, or a note title can never become a second command — the arguments are
 * passed to `spawn` as an array and never concatenated into a string.
 *
 * Why binaries and not command lines: a prefix match on a string is a parser,
 * and a parser for shell syntax is how `git status; rm -rf ~` gets in.
 */
export function parseAllowlist(value) {
  if (!value) return [];
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !/[\s;&|`$<>]/.test(item));
}

/** Is this binary, with these arguments, allowed? */
export function isAllowed(bin, args, allowlist) {
  if (!bin || !allowlist.includes(bin)) return false;
  if (!Array.isArray(args)) return false;
  // No argument may carry a NUL byte, and none may be so long that it is really
  // a payload rather than an argument.
  return args.every((arg) => typeof arg === "string" && !arg.includes("\0") && arg.length <= 4096);
}

function runCommand(bin, args, { cwd, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    // No shell, ever: the binary and its arguments are separate values.
    const child = spawn(bin, args, {
      cwd: cwd && existsSync(cwd) ? cwd : process.cwd(),
      env: { ...process.env, AETHER: "1" },
    });
    let stdout = "";
    let stderr = "";
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGKILL");
    }, Math.min(timeoutMs ?? DEFAULT_TIMEOUT, 120_000));
    child.stdout.on("data", (chunk) => {
      if (stdout.length < 1_000_000) stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 1_000_000) stderr += chunk.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: killed ? 124 : code ?? 1, stdout, stderr, ms: Date.now() - started, killed });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: `${stderr}${error.message}`, ms: Date.now() - started });
    });
  });
}

export function createBridge(options = {}) {
  const token = options.token ?? ensureToken();
  const allowlist = parseAllowlist(options.allowlist ?? process.env.AETHER_BRIDGE_ALLOW ?? "");
  // pi-lens-ignore: no-console-except-error-js -- a CLI daemon's stdout is its interface
  const log = options.log ?? ((line) => console.log(line));

  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    const headers = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      response.writeHead(204, headers);
      response.end();
      return;
    }

    if (request.url === "/health" && request.method === "GET") {
      response.writeHead(200, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true, bridge: VERSION, commands: allowlist.length }));
      return;
    }

    if (request.url !== "/exec" || request.method !== "POST") {
      response.writeHead(404, headers);
      response.end();
      return;
    }

    const auth = request.headers.authorization ?? "";
    if (auth !== `Bearer ${token}`) {
      response.writeHead(401, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }

    let body = "";
    for await (const chunk of request) {
      body += chunk;
      if (body.length > MAX_BODY) {
        response.writeHead(413, headers);
        response.end();
        return;
      }
    }

    let payload;
    try {
      payload = JSON.parse(body || "{}");
    } catch {
      response.writeHead(400, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "bad json" }));
      return;
    }

    const bin = typeof payload.bin === "string" ? payload.bin : "";
    const args = Array.isArray(payload.args) ? payload.args : [];
    if (!bin) {
      response.writeHead(400, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "missing binary" }));
      return;
    }
    if (!isAllowed(bin, args, allowlist)) {
      log(`[refused] ${bin} ${args.join(" ")}`);
      response.writeHead(403, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "binary not allowed", bin }));
      return;
    }

    const result = await runCommand(bin, args, { cwd: payload.cwd, timeoutMs: payload.timeoutMs });
    log(`[exec ${result.code}] ${bin} ${args.join(" ")} (${result.ms}ms)`);
    response.writeHead(200, { ...headers, "Content-Type": "application/json" });
    response.end(JSON.stringify(result));
  });

  return { server, token, allowlist, listen: (port = DEFAULT_PORT) => new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server.address()));
  }), close: () => new Promise((resolve) => server.close(resolve)) };
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const port = Number(process.env.AETHER_BRIDGE_PORT ?? DEFAULT_PORT);
  const bridge = createBridge();
  if (bridge.allowlist.length === 0) {
    // pi-lens-ignore: no-console-except-error-js -- the operator needs this warning on stdout
    console.warn("aether-bridge: no command is allowed. Set AETHER_BRIDGE_ALLOW to a list of prefixes.");
  }
  await bridge.listen(port);
  // pi-lens-ignore: no-console-except-error-js -- startup report for the operator
  console.log(`aether-bridge ${VERSION} on http://127.0.0.1:${port}`);
  // pi-lens-ignore: no-console-except-error-js -- startup report for the operator
  console.log(`token: ${tokenPath()}`);
  // pi-lens-ignore: no-console-except-error-js -- startup report for the operator
  console.log(`allowlist: ${bridge.allowlist.length} prefix(es)`);
}
