export interface TapEvent<Map> {
  name: keyof Map & string;
  payload: Map[keyof Map];
  at: number;
}

/**
 * Synchronous, dependency-free event bus. Handlers are isolated: one throwing
 * listener cannot stop delivery to the others or break the caller.
 */
export class EventBus<Map extends object> {
  private handlers = new Map<keyof Map, Set<(payload: unknown) => void>>();
  private taps = new Set<(event: TapEvent<Map>) => void>();
  private emitted = 0;

  get emissions(): number {
    return this.emitted;
  }

  on<K extends keyof Map>(name: K, handler: (payload: Map[K]) => void): () => void {
    let set = this.handlers.get(name);
    if (!set) {
      set = new Set();
      this.handlers.set(name, set);
    }
    const wrapped = handler as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
      if (set?.size === 0) this.handlers.delete(name);
    };
  }

  once<K extends keyof Map>(name: K, handler: (payload: Map[K]) => void): () => void {
    const off = this.on(name, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  /** Observability hook used by the Monitor app. Returns an unsubscribe fn. */
  tap(listener: (event: TapEvent<Map>) => void): () => void {
    this.taps.add(listener);
    return () => this.taps.delete(listener);
  }

  emit<K extends keyof Map>(name: K, payload: Map[K]): void {
    this.emitted += 1;
    const set = this.handlers.get(name);
    if (set) {
      for (const handler of [...set]) {
        try {
          handler(payload);
        } catch (error) {
          console.error(`[aether] listener for "${String(name)}" failed`, error);
        }
      }
    }
    if (this.taps.size > 0) {
      const event: TapEvent<Map> = { name: name as keyof Map & string, payload, at: Date.now() };
      for (const listener of [...this.taps]) {
        try {
          listener(event);
        } catch (error) {
          console.error("[aether] tap listener failed", error);
        }
      }
    }
  }

  clear(): void {
    this.handlers.clear();
    this.taps.clear();
  }
}
