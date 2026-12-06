import { webcrypto } from "node:crypto";
import { expect, test } from "@playwright/test";
import { errorGuard, gotoApp, reloadApp, runIntent } from "./helpers";

/**
 * Signatures: a signed module runs, a tampered one never starts, and the panel
 * says who signed what. The signature is produced here with the same WebCrypto
 * the browser uses — no mock.
 */

const BODY = `export default { mount(ctx) {
  const el = document.createElement("div");
  el.className = "app signed-app";
  el.textContent = "signed and running";
  ctx.root.append(el);
} };`;

async function sign(body: string): Promise<{ key: { kty: string; crv: string; x: string; y: string }; sig: string }> {
  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = (await webcrypto.subtle.exportKey("jwk", pair.publicKey)) as { x: string; y: string };
  const raw = await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(body));
  return {
    key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
    sig: Buffer.from(new Uint8Array(raw)).toString("base64"),
  };
}

function moduleSource(id: string, name: string, body: string, signature?: { key: unknown; sig: string }): string {
  const header = {
    id,
    name,
    capabilities: { fsRead: ["/notes/**"] },
    ...(signature ? { signedBy: signature } : {}),
  };
  return `/* aether-module: ${JSON.stringify(header)} */\n${body}`;
}

test("a signed module runs and the panel reports the signer", async ({ page }) => {
  const assertNoErrors = errorGuard(page);
  await gotoApp(page);
  const signature = await sign(BODY);
  await page.evaluate(
    ({ source }) => window.aether?.kernel.fs.write("/system/modules/signed.js", source, { createParents: true }),
    { source: moduleSource("signed", "Signed", BODY, signature) },
  );
  await reloadApp(page);

  await runIntent(page, "open signed");
  await expect(page.locator(".signed-app")).toContainText("signed and running");

  await page.keyboard.press("Control+k");
  await page.locator(".intent-input").fill("modules");
  await page.keyboard.press("Enter");
  const panel = page.locator(".modules-dialog");
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role="module-trust"]').first()).toContainText("firmato".length > 0 ? /signed|firmato/ : /signed/);
  assertNoErrors();
});

test("a tampered signed module never starts", async ({ page }) => {
  const assertNoErrors = errorGuard(page, { ignore: [/signature|firma/i] });
  await gotoApp(page);
  const signature = await sign(BODY);
  const tampered = `${BODY}\n// injected after signing`;
  await page.evaluate(
    ({ source }) => window.aether?.kernel.fs.write("/system/modules/tampered.js", source, { createParents: true }),
    { source: moduleSource("tampered", "Tampered", tampered, signature) },
  );
  await reloadApp(page);

  await runIntent(page, "open tampered");
  await expect(page.locator(".surface-error")).toContainText(/signature|firma|match/i, { timeout: 10_000 });
  // The code never ran: its own surface is absent.
  await expect(page.locator(".signed-app")).toHaveCount(0);
  assertNoErrors();
});
