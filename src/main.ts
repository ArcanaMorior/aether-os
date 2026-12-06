import "./design/tokens.css";
import "./design/base.css";
import { Kernel } from "@/kernel/kernel";
import { registerApps } from "@/apps/registry";
import { Shell } from "@/shell/shell";
import { browserStore } from "@/shared/storage";
import { applyDocumentLocale, loadTranslations } from "@/shared/i18n";

declare global {
  interface Window {
    aether?: { kernel: Kernel; shell: Shell };
  }
}

async function start(): Promise<void> {
  // The locale chunk must be in memory before any module builds its labels.
  await loadTranslations();
  applyDocumentLocale();

  const mount = document.getElementById("app");
  if (!mount) throw new Error("AETHER: #app mount point is missing.");

  const kernel = new Kernel({ storage: browserStore() });
  registerApps(kernel);

  const shell = new Shell(kernel, mount);
  kernel.boot();

  const restored = kernel.restoreSession();
  if (restored === 0) {
    kernel.launch("notes", { path: "/notes/Welcome.md" });
  }

  window.addEventListener("pagehide", () => kernel.persistNow());
  window.aether = { kernel, shell };
}

void start();
