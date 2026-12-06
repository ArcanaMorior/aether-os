/**
 * WebAssembly modules: real programs, with a memory ceiling that the runtime
 * enforces rather than the host hoping.
 *
 * The trick that makes the quota real is the ABI: the module **imports** its
 * memory instead of exporting it, and the host creates that memory with a
 * `maximum`. Growing past it is a trap inside the module, not an OOM in the tab.
 *
 * Everything the module can do arrives through `env.*` imports, which the caller
 * binds to the same capability-checked filesystem the JS worker runtime uses.
 */
export interface WasmHost {
  /** Writes a file, already checked against capabilities. */
  writeFile: (path: string, text: string) => void;
  /** Reads a file, already checked. Returns null when it cannot. */
  readFile: (path: string) => string | null;
  /** Receives a surface tree, serialised as JSON by the module. */
  render: (json: string) => void;
  /** Diagnostics from the module. */
  log: (message: string) => void;
}

export interface WasmOptions {
  entry?: string;
  /** Pages of 64 KiB the module may use. This is the quota. */
  memoryPages?: number;
  host: WasmHost;
}

export interface WasmResult {
  ok: boolean;
  error?: string;
  value?: number;
  ms: number;
  /** Pages the memory ended up at. */
  pages: number;
  /** True when the module tried to exceed its quota. */
  exceeded?: boolean;
}

export const DEFAULT_MEMORY_PAGES = 16;
const MAX_MEMORY_PAGES = 512; // 32 MiB: a ceiling that is still a ceiling

/** Base64 → bytes. A module file carries its binary this way (the VFS is text). */
export function decodeWasmBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function readString(memory: WebAssembly.Memory, pointer: number, length: number): string {
  if (pointer < 0 || length < 0 || pointer + length > memory.buffer.byteLength) return "";
  return new TextDecoder().decode(new Uint8Array(memory.buffer, pointer, length));
}

/**
 * Instantiates and runs a module once. The host owns the memory, so the quota is
 * structural; a trap is reported as a result, never thrown at the caller.
 */
export function runWasm(bytes: Uint8Array<ArrayBuffer>, options: WasmOptions): WasmResult {
  const started = Date.now();
  const pages = Math.min(MAX_MEMORY_PAGES, Math.max(1, options.memoryPages ?? DEFAULT_MEMORY_PAGES));
  const entry = options.entry ?? "run";

  let module: WebAssembly.Module;
  try {
    module = new WebAssembly.Module(bytes);
  } catch (error) {
    return { ok: false, error: `Not a valid WebAssembly module: ${(error as Error).message}`, ms: 0, pages: 0 };
  }

  const imports = WebAssembly.Module.imports(module);
  const needsMemory = imports.some((item) => item.module === "env" && item.name === "memory");
  if (!needsMemory) {
    // Without an imported memory there is no quota to enforce, so the module is
    // refused instead of trusted to behave.
    return {
      ok: false,
      error: "The module must import its memory (`(import \"env\" \"memory\" (memory N M))`) so the host can cap it.",
      ms: Date.now() - started,
      pages: 0,
    };
  }

  /**
   * The quota is the host's to give, but a module may declare a *smaller*
   * maximum of its own, and the runtime refuses a memory that is larger than
   * that. So the host tries its own ceiling first and steps down to the module's
   * own limits rather than failing to run at all.
   */
  /**
   * The quota is the host's to give, but a module may declare a *smaller*
   * maximum of its own, and the runtime refuses a memory larger than that. So the
   * host tries its own ceiling first and steps down to the module's limit rather
   * than failing to run at all.
   */
  type Attempt = { instance: WebAssembly.Instance; memory: WebAssembly.Memory; pages: number };
  const attempt = (maximum: number): Attempt | null => {
    const memory = new WebAssembly.Memory({ initial: 1, maximum });
    try {
      const instance = new WebAssembly.Instance(module, {
        env: {
          memory,
          fs_write: (pathPtr: number, pathLen: number, dataPtr: number, dataLen: number): number => {
            const path = readString(memory, pathPtr, pathLen);
            const data = readString(memory, dataPtr, dataLen);
            if (!path) return -1;
            try {
              options.host.writeFile(path, data);
              return 0;
            } catch (error) {
              options.host.log(`fs_write refused: ${(error as Error).message}`);
              return -2;
            }
          },
          fs_read: (pathPtr: number, pathLen: number, outPtr: number, outMax: number): number => {
            const path = readString(memory, pathPtr, pathLen);
            const content = path ? options.host.readFile(path) : null;
            if (content === null) return -1;
            const encoded = new TextEncoder().encode(content);
            const length = Math.min(encoded.length, Math.max(0, outMax));
            new Uint8Array(memory.buffer, outPtr, length).set(encoded.subarray(0, length));
            return length;
          },
          render: (jsonPtr: number, jsonLen: number): number => {
            try {
              options.host.render(readString(memory, jsonPtr, jsonLen));
              return 0;
            } catch (error) {
              options.host.log(`render refused: ${(error as Error).message}`);
              return -1;
            }
          },
          log: (messagePtr: number, messageLen: number): void => {
            options.host.log(readString(memory, messagePtr, messageLen));
          },
        },
      });
      return { instance, memory, pages: maximum };
    } catch {
      return null;
    }
  };

  const started2 = attempt(pages) ?? attempt(4) ?? attempt(1);
  if (!started2) {
    return {
      ok: false,
      error: "Could not instantiate: the module's memory declaration does not fit the host quota.",
      ms: Date.now() - started,
      pages: 0,
    };
  }
  const { instance } = started2;
  const effectivePages = started2.pages;

  const exported = instance.exports[entry];
  if (typeof exported !== "function") {
    return {
      ok: false,
      error: `The module does not export a "${entry}" function.`,
      ms: Date.now() - started,
      pages: effectivePages,
    };
  }

  try {
    const value = (exported as () => unknown)();
    return {
      ok: true,
      value: typeof value === "number" ? value : undefined,
      ms: Date.now() - started,
      pages: effectivePages,
    };
  } catch (error) {
    const message = (error as Error).message;
    const exceeded = /memory|grow|maximum/i.test(message);
    return {
      ok: false,
      error: exceeded
        ? `Stopped: the module exceeded its ${pages}-page memory quota.`
        : `Module trapped: ${message}`,
      exceeded,
      ms: Date.now() - started,
      pages: effectivePages,
    };
  }
}
