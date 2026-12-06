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

  runIntentFromUrl(kernel);

  window.addEventListener("pagehide", () => kernel.persistNow());
  window.aether = { kernel, shell };

  // Installability is not needed for the first paint: load it after the shell.
  void import("@/design/pwa").then((pwa) => {
    pwa.watchInstallPrompt();
    if (import.meta.env.PROD) void pwa.registerServiceWorker();
  });
}

/**
 * `?intent=new%20note` runs one command after boot — this is what an installed
 * app's manifest shortcuts point at.
 */
function runIntentFromUrl(kernel: Kernel): void {
  const query = new URLSearchParams(window.location.search).get("intent");
  if (!query) return;
  const [best] = kernel.intents.search(query, 1);
  if (!best) {
    kernel.notify(`No intent matches "${query}".`, "warn");
    return;
  }
  void best.command.run(best.arg ?? "");
}

void start();
