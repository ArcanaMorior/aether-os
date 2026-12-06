import type {
  FsChange,
  HistorySummary,
  PipeEnvelope,
  PipeLink,
  PipeState,
  ProcessRecord,
  ProcessState,
  Settings,
  ToastTone,
} from "@/shared/types";

export interface KernelEventMap {
  "kernel:ready": { nodes: number; apps: number };
  "kernel:reset": Record<string, never>;
  "fs:change": FsChange;
  "process:spawn": { process: ProcessRecord };
  "process:focus": { appId: string | null };
  "process:params": { appId: string; params: Record<string, string> };
  "process:state": { appId: string; state: ProcessState };
  "process:close": { appId: string };
  "settings:change": Settings;
  "toast": { id: string; message: string; tone: ToastTone };
  "intent:run": { id: string; title: string; input: string };
  "persistence:save": { bytes: number };
  "persistence:error": { reason: "quota" | "unknown" | "schema" };
  "pipe:change": PipeState;
  "pipe:data": { link: PipeLink; envelope: PipeEnvelope };
  "history:change": { entries: HistorySummary[]; cursor: number };
  "history:restore": { index: number; label: string };
  "link:peers": { peers: number; linked: boolean };
  "recipes:change": { count: number; live: number };
  "rules:change": { count: number; enabled: number };
  "lenses:change": { count: number };
  "index:update": { path: string };
  "ui:split": { appId: string | null };
  "rule:fired": { id: string; name: string; at: number; path?: string };
  "audit:write": { entry: import("./audit").AuditEntry };
  "recipe:live": { id: string; name: string; preview: string; at: number; filtered: boolean };
}
