/** Minimal storage contract so the kernel is testable and DOM-free. */
export interface KeyValueStore {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryStore implements KeyValueStore {
  private data = new Map<string, string>();

  read(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.data.set(key, value);
  }

  remove(key: string): void {
    this.data.delete(key);
  }
}

/** Returns null when storage is unavailable (private mode, SSR, tests). */
export function browserStore(): KeyValueStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const probe = "__aether_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return {
      read: (key) => localStorage.getItem(key),
      write: (key, value) => localStorage.setItem(key, value),
      remove: (key) => localStorage.removeItem(key),
    };
  } catch {
    return null;
  }
}
