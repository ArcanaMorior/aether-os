import { describe, expect, it } from "vitest";
import { decryptText, encryptText, isEncryptedPayload } from "../src/design/crypto";

/**
 * The crypto is WebCrypto only, so these run in Node against the same primitives
 * the browser provides — no mock, no stand-in.
 */
describe("workspace encryption", () => {
  it("round-trips a payload", async () => {
    const payload = await encryptText("correct horse battery", '{"hello":"world"}');
    expect(isEncryptedPayload(payload)).toBe(true);
    expect(payload.ct).not.toContain("hello");
    expect(await decryptText("correct horse battery", payload)).toBe('{"hello":"world"}');
  });

  it("refuses a wrong passphrase instead of returning garbage", async () => {
    const payload = await encryptText("right-passphrase", "secret");
    expect(await decryptText("wrong-passphrase", payload)).toBeNull();
  });

  it("refuses a tampered ciphertext", async () => {
    const payload = await encryptText("right-passphrase", "secret");
    const bytes = atob(payload.ct).split("");
    bytes[0] = String.fromCharCode(bytes[0]!.charCodeAt(0) ^ 0xff);
    const tampered = { ...payload, ct: btoa(bytes.join("")) };
    expect(await decryptText("right-passphrase", tampered)).toBeNull();
  });

  it("uses a fresh salt and IV for every save", async () => {
    const first = await encryptText("passphrase-1", "same text");
    const second = await encryptText("passphrase-1", "same text");
    expect(first.salt).not.toBe(second.salt);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ct).not.toBe(second.ct);
  });

  it("recognises only its own envelope", () => {
    expect(isEncryptedPayload(null)).toBe(false);
    expect(isEncryptedPayload({ v: 1, plain: "x" })).toBe(false);
    expect(isEncryptedPayload({ v: 2, k: "nope", salt: "a", iv: "b", ct: "c" })).toBe(false);
  });
});
