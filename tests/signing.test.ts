import { describe, expect, it } from "vitest";
import { fingerprint, signBody, verifyModule } from "../src/kernel/signing";

describe("module signatures", () => {
  it("signs a body and verifies it", async () => {
    const body = "export default { mount() {} };";
    const signature = await signBody(body);
    const result = await verifyModule(body, signature);
    expect(result.ok).toBe(true);
    expect(result.fingerprint).toMatch(/^[0-9a-f]{4} [0-9a-f]{4}/);
  });

  it("refuses a body that changed after signing", async () => {
    const signature = await signBody("export default { mount() {} };");
    const tampered = await verifyModule("export default { mount() { steal(); } };", signature);
    expect(tampered.ok).toBe(false);
    expect(tampered.reason).toContain("does not match");
  });

  it("refuses an unsigned module and a broken signature", async () => {
    expect((await verifyModule("body", null)).reason).toContain("not signed");
    expect((await verifyModule("body", {})).reason).toContain("no usable key");
    expect((await verifyModule("body", { key: { kty: "EC", crv: "P-256", x: "a", y: "b" }, sig: "" })).reason).toContain("empty");
  });

  it("gives the same fingerprint for the same key, and different ones otherwise", async () => {
    const one = await signBody("a");
    const other = await signBody("a");
    expect(await fingerprint(one.key)).toBe(await fingerprint(one.key));
    expect(await fingerprint(one.key)).not.toBe(await fingerprint(other.key));
  });

  it("keeps the manifest out of the signed surface", async () => {
    // The signature covers the body only: a module can be re-labelled (name,
    // version) without invalidating who signed the code.
    const body = "export default { mount() {} };";
    const signature = await signBody(body);
    expect((await verifyModule(body, signature)).ok).toBe(true);
    expect((await verifyModule(`${body}\n// renamed`, signature)).ok).toBe(false);
  });
});
