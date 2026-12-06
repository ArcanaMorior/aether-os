import type { Glyph, ProcessRecord } from "@/shared/types";
import type { EventBus } from "./event-bus";
import type { KernelEventMap } from "./events";

interface AppIdentity {
  id: string;
  name: string;
  glyph: Glyph;
}

/**
 * Owns module lifecycles. One instance per app; state is either active or
 * background. The shell mirrors these records as mounted layers.
 */
export class ProcessManager {
  private records = new Map<string, ProcessRecord>();
  private activeId: string | null = null;

  constructor(
    private readonly bus: EventBus<KernelEventMap>,
    private readonly now: () => number = Date.now,
  ) {}

  get activeAppId(): string | null {
    return this.activeId;
  }

  get(appId: string): ProcessRecord | undefined {
    return this.records.get(appId);
  }

  list(): ProcessRecord[] {
    return [...this.records.values()].sort((a, b) => {
      if (a.state !== b.state) return a.state === "active" ? -1 : 1;
      return b.lastFocusedAt - a.lastFocusedAt;
    });
  }

  spawn(app: AppIdentity, params: Record<string, string> = {}): ProcessRecord {
    const existing = this.records.get(app.id);
    if (existing) return existing;

    const ts = this.now();
    const record: ProcessRecord = {
      appId: app.id,
      name: app.name,
      glyph: app.glyph,
      state: "background",
      params: { ...params },
      startedAt: ts,
      lastFocusedAt: ts,
    };
    this.records.set(app.id, record);
    this.bus.emit("process:spawn", { process: { ...record } });
    return record;
  }

  focus(appId: string): boolean {
    const target = this.records.get(appId);
    if (!target) return false;

    if (this.activeId === appId) {
      target.lastFocusedAt = this.now();
      this.bus.emit("process:focus", { appId });
      return true;
    }

    const previous = this.activeId ? this.records.get(this.activeId) : undefined;
    if (previous && previous.state === "active") {
      previous.state = "background";
      this.bus.emit("process:state", { appId: previous.appId, state: "background" });
    }

    this.activeId = appId;
    target.state = "active";
    target.lastFocusedAt = this.now();
    this.bus.emit("process:state", { appId, state: "active" });
    this.bus.emit("process:focus", { appId });
    return true;
  }

  updateParams(appId: string, params: Record<string, string>): ProcessRecord | null {
    const record = this.records.get(appId);
    if (!record) return null;
    record.params = { ...record.params, ...params };
    this.bus.emit("process:params", { appId, params: { ...record.params } });
    return record;
  }

  close(appId: string): boolean {
    const record = this.records.get(appId);
    if (!record) return false;
    const wasActive = this.activeId === appId;
    this.records.delete(appId);
    this.bus.emit("process:close", { appId });

    if (wasActive) {
      this.activeId = null;
      const next = this.list().sort((a, b) => b.lastFocusedAt - a.lastFocusedAt)[0];
      if (next) {
        this.focus(next.appId);
      } else {
        this.bus.emit("process:focus", { appId: null });
      }
    }
    return true;
  }

  closeAll(): void {
    const ids = [...this.records.keys()];
    this.records.clear();
    this.activeId = null;
    for (const appId of ids) this.bus.emit("process:close", { appId });
    this.bus.emit("process:focus", { appId: null });
  }
}
