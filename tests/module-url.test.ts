import { describe, expect, it } from "vitest";
import { fetchModule, isFetchableUrl } from "../src/shell/module-url";
import { modulePath } from "../src/kernel/modules";

const SOURCE = `/* aether-module: {"id":"remote","name":"Remote","capabilities":{"fsRead":["/notes/**"]}} */
export default { mount() {} };`;

const reply = (body: string, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => body,
});

describe("module URLs", () => {
  it("accepts public http(s) and refuses everything else", () => {
    expect(isFetchableUrl("https://example.com/m.js")).toBe(true);
    expect(isFetchableUrl("http://example.com/m.js")).toBe(true);
    expect(isFetchableUrl("javascript:alert(1)")).toBe(false);
    expect(isFetchableUrl("file:///etc/passwd")).toBe(false);
    expect(isFetchableUrl("not a url")).toBe(false);
    expect(isFetchableUrl("https://user:pass@example.com/m.js")).toBe(false);
  });

  it("refuses the local network: a pasted URL must not become a scanner", () => {
    for (const url of [
      "http://127.0.0.1:7788/m.js",
      "http://localhost/m.js",
      "http://192.168.1.10/m.js",
      "http://10.0.0.5/m.js",
      "http://172.16.4.4/m.js",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/m.js",
    ]) {
      expect(isFetchableUrl(url), url).toBe(false);
    }
  });

  it("fetches, parses and reports where it came from", async () => {
    const result = await fetchModule({
      url: "https://example.com/remote.aether-module.js",
      fetchImpl: async () => reply(SOURCE),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.id).toBe("remote");
    expect(result.url).toBe("https://example.com/remote.aether-module.js");
    expect(modulePath(result.manifest.id)).toBe("/system/modules/remote.js");
  });

  it("explains a refusal instead of throwing", async () => {
    const denied = await fetchModule({ url: "https://example.com/x.js", fetchImpl: async () => reply("", 403) });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error).toContain("CORS");

    const broken = await fetchModule({ url: "https://example.com/x.js", fetchImpl: async () => reply("nope") });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.error).toContain("aether-module");

    const offline = await fetchModule({
      url: "https://example.com/x.js",
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    expect(offline.ok).toBe(false);
    if (!offline.ok) expect(offline.error).toContain("network down");
  });

  it("refuses a file that is too large to be a module", async () => {
    const huge = await fetchModule({
      url: "https://example.com/x.js",
      fetchImpl: async () => reply("x".repeat(600_000)),
      maxBytes: 1_000,
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toContain("too large");
  });
});
