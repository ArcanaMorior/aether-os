import { afterEach, describe, expect, it } from "vitest";
import { createBridge, isAllowed, parseAllowlist } from "../bridge/aether-bridge.mjs";

/**
 * The bridge is the one component with teeth, so its refusals are the feature:
 * no token, no allowlist match, no execution.
 */

let running: { close: () => Promise<void> } | null = null;

afterEach(async () => {
  await running?.close();
  running = null;
});

async function start(options: Record<string, unknown> = {}) {
  const bridge = createBridge({
    token: "test-token",
    allowlist: "echo,ls",
    log: () => undefined,
    ...options,
  });
  const address = (await bridge.listen(0)) as { port: number };
  running = { close: () => bridge.close() };
  return { base: `http://127.0.0.1:${address.port}`, bridge };
}

describe("bridge allowlist", () => {
  it("is a list of binaries, and nothing else", () => {
    const allow = parseAllowlist("git, ls ,cat,rm -rf /");
    expect(allow).toEqual(["git", "ls", "cat"]);
    expect(isAllowed("git", ["status"], allow)).toBe(true);
    expect(isAllowed("lsblk", [], allow)).toBe(false);
    expect(isAllowed("sh", ["-c", "rm -rf ~"], allow)).toBe(false);
  });

  it("refuses arguments that are really payloads", () => {
    const allow = ["git"];
    expect(isAllowed("git", ["status; rm -rf /"], allow)).toBe(true); // harmless: no shell
    expect(isAllowed("git", ["a\u0000b"], allow)).toBe(false);
    expect(isAllowed("git", ["x".repeat(5000)], allow)).toBe(false);
    expect(isAllowed("git", "status" as unknown as string[], allow)).toBe(false);
  });

  it("refuses everything when the list is empty", () => {
    expect(parseAllowlist("")).toEqual([]);
    expect(isAllowed("ls", [], [])).toBe(false);
  });
});

describe("bridge server", () => {
  it("answers health without a token", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; commands: number };
    expect(body.ok).toBe(true);
    expect(body.commands).toBe(2);
  });

  it("refuses exec without the token", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/exec`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bin: "echo", args: ["hi"] }),
    });
    expect(response.status).toBe(401);
  });

  it("refuses a command outside the allowlist", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/exec`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ bin: "rm", args: ["-rf", "/tmp/nope"] }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("binary not allowed");
  });

  it("runs an allowed command and returns its output", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/exec`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ bin: "echo", args: ["hello", "from", "the", "bridge"] }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { code: number; stdout: string };
    expect(body.code).toBe(0);
    expect(body.stdout.trim()).toBe("hello from the bridge");
  });

  it("answers only localhost origins in CORS", async () => {
    const { base } = await start();
    const local = await fetch(`${base}/health`, { headers: { Origin: "http://localhost:5173" } });
    expect(local.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const remote = await fetch(`${base}/health`, { headers: { Origin: "https://evil.example" } });
    expect(remote.headers.get("access-control-allow-origin")).toBeNull();
  });
});
