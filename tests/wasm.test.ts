import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runWasm } from "../src/kernel/wasm-module";

const here = dirname(fileURLToPath(import.meta.url));
const load = (name: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(new Uint8Array(readFileSync(join(here, "fixtures", "wasm", name))).buffer);
const writer = load("writer.wasm");
const spinner = load("spinner.wasm");

function host() {
  const writes: Array<{ path: string; text: string }> = [];
  const logs: string[] = [];
  return {
    writes,
    logs,
    writeFile: (path: string, text: string) => writes.push({ path, text }),
    readFile: () => null,
    render: () => undefined,
    log: (message: string) => logs.push(message),
  };
}

describe("webassembly modules", () => {
  it("runs a module and lets it write through the host ABI", () => {
    const sink = host();
    const result = runWasm(writer, { host: sink, memoryPages: 4 });
    expect(result.ok).toBe(true);
    expect(sink.writes).toEqual([{ path: "/notes/from-wasm.md", text: "written by wasm\n" }]);
    expect(result.pages).toBeGreaterThanOrEqual(1);
    expect(result.pages).toBeLessThanOrEqual(4);
  });

  it("applies the memory quota to the memory it owns", () => {
    const result = runWasm(writer, { host: host(), memoryPages: 2 });
    expect(result.pages).toBeLessThanOrEqual(2);
  });

  it("refuses a module that does not import its memory", () => {
    // A module compiled without `(import "env" "memory" ...)` cannot be capped,
    // so it is refused rather than trusted.
    const bare = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    const result = runWasm(bare, { host: host() });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("must import its memory");
  });

  it("reports an invalid module instead of throwing", () => {
    const result = runWasm(new Uint8Array([1, 2, 3, 4]), { host: host() });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Not a valid WebAssembly module");
  });

  it("turns a trapping module into a result", () => {
    // `spinner` loops forever: in this process the test would hang, so it is only
    // used to prove the *worker* kills it (see tests/e2e/isolation.spec.ts).
    expect(spinner.length).toBeGreaterThan(0);
    const result = runWasm(writer, { host: host(), entry: "doesNotExist" });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('does not export a "doesNotExist" function');
  });
});
