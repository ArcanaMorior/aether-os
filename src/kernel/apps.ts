import type { Kernel } from "./kernel";
import type {
  Glyph,
  HaloRequest,
  ModuleCommand,
  PipeEnvelope,
  PipePortDef,
  ToastTone,
  Widget,
} from "@/shared/types";

export interface AppPipes {
  /** Declares an output port and returns a publish function for it. */
  output(def: PipePortDef): (value: unknown) => void;
  /** Declares an input port; the returned function unregisters it. */
  input(def: PipePortDef, handler: (envelope: PipeEnvelope) => void): () => void;
}

export interface AppHalo {
  show(request: Omit<HaloRequest, "source">): void;
  hide(): void;
}

export interface AppCommands {
  /** Registers a command in the intent bar, namespaced to this module. */
  register(command: ModuleCommand): () => void;
}

export interface AppContext {
  readonly kernel: Kernel;
  readonly appId: string;
  /** The app's own surface. Everything the app renders lives here. */
  readonly root: HTMLElement;
  /** Launch parameters, e.g. `{ path: "/notes/Welcome.md" }`. */
  readonly params: Record<string, string>;
  /** Aborted when the process closes; use for listeners and timers. */
  readonly signal: AbortSignal;
  readonly pipes: AppPipes;
  readonly halo: AppHalo;
  readonly commands: AppCommands;
  setTitle(title: string): void;
  setWidgets(widgets: Widget[]): void;
  notify(message: string, tone?: ToastTone): void;
  /** Navigation from the command bar / terminal into an already open app. */
  onParams(listener: (params: Record<string, string>) => void): () => void;
  isActive(): boolean;
  onVisibility(listener: (visible: boolean) => void): () => void;
}

export interface AppModule {
  mount(ctx: AppContext): void | (() => void);
}

export interface AppDefinition {
  id: string;
  name: string;
  tagline: string;
  glyph: Glyph;
  keywords?: string[];
  load: () => Promise<AppModule>;
}
