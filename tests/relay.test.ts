import { afterEach, describe, expect, it } from "vitest";
import { createRelay } from "../relay/aether-relay.mjs";

/**
 * The relay is a room with a fan-out. These tests are about what it refuses as
 * much as what it forwards: origins, tokens, and rooms are the whole model.
 */
let running: { close: () => Promise<void> } | null = null;

afterEach(async () => {
  await running?.close();
  running = null;
});

async function start(options: Record<string, unknown> = {}) {
  const relay = createRelay({ token: "s3cret", log: () => undefined, ...options });
  const address = (await relay.listen(0)) as { port: number };
  running = { close: () => relay.close() };
  return { base: `http://127.0.0.1:${address.port}`, relay };
}

describe("relay", () => {
  it("reports health", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; peers: number };
    expect(body.ok).toBe(true);
    expect(body.peers).toBe(0);
  });

  it("refuses a room without the token", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/publish?room=x`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:4173" },
      body: "{}",
    });
    expect(response.status).toBe(401);
  });

  it("refuses an origin that is not localhost", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/publish?room=x&token=s3cret`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("forwards a message to the other session in the room", async () => {
    const { base, relay } = await start();
    const controller = new AbortController();
    const stream = await fetch(`${base}/events?room=officina&token=s3cret`, {
      headers: { Origin: "http://localhost:4173" },
      signal: controller.signal,
    });
    expect(stream.status).toBe(200);
    expect(stream.body).not.toBeNull();
    const reader = stream.body?.getReader();

    // Wait until the relay has registered the subscriber (the first chunk is the
    // ": connected" comment, so the stream is read until the payload arrives).
    await new Promise((resolve) => setTimeout(resolve, 50));
    const published = await fetch(`${base}/publish?room=officina&token=s3cret`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:4173" },
      body: JSON.stringify({ t: "ops", id: "peer", seq: 1, ops: [] }),
    });
    expect((await published.json()) as { delivered: number }).toMatchObject({ delivered: 1 });

    let received = "";
    while (!received.includes('"t":"ops"') && reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += new TextDecoder().decode(chunk.value);
    }
    expect(received).toContain('"t":"ops"');
    controller.abort();
    void relay;
  });

  it("keeps rooms apart", async () => {
    const { base, relay } = await start();
    const controller = new AbortController();
    await fetch(`${base}/events?room=one&token=s3cret`, {
      headers: { Origin: "http://localhost:4173" },
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const other = await fetch(`${base}/publish?room=two&token=s3cret`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:4173" },
      body: JSON.stringify({ t: "ping", id: "peer" }),
    });
    expect((await other.json()) as { delivered: number }).toMatchObject({ delivered: 0 });
    expect(relay.rooms.size).toBe(1);
    controller.abort();
  });
});
