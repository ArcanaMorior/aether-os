import "./design/tokens.css";
import "./design/base.css";
import { Kernel } from "@/kernel/kernel";
import { registerApps } from "@/apps/registry";
import { Shell } from "@/shell/shell";
import { STATE_KEY } from "@/kernel/persistence";


import { applyDocumentLocale, loadTranslations, t } from "@/shared/i18n";


/** Read by the performance spec; the shell is up when `ready` is true. */
export const bootMetrics = { ready: false };

declare global {
  interface Window {
    aether?: {
      kernel: Kernel;
      shell: Shell;
      store: import("@/design/store").WorkspaceStore;
      bootMetrics: typeof bootMetrics;
    };
  }
}

async function start(): Promise<void> {
  performance.mark("aether:boot:start");
  // The locale chunk must be in memory before any module builds its labels.
  await loadTranslations();
  applyDocumentLocale();

  const mount = document.getElementById("app");
  if (!mount) throw new Error("AETHER: #app mount point is missing.");

  // A pre-boot dialog is possible here: the workspace may be encrypted, and the
  // kernel cannot be created without its plaintext.
  const { openWorkspaceStore } = await import("@/design/store");
  const store = await openWorkspaceStore({
    key: STATE_KEY,
    askPassphrase: async () => {
      const { askPassphrase } = await import("@/design/unlock");
      return askPassphrase({ mode: "unlock" });
    },
  });
  const kernel = new Kernel({ storage: store });
  registerApps(kernel);

  const shell = new Shell(kernel, mount);
  kernel.boot();

  const restored = kernel.restoreSession();
  if (restored === 0) {
    kernel.launch("notes", { path: "/notes/Welcome.md" });
  }

  runIntentFromUrl(kernel);

  window.addEventListener("pagehide", () => {
    kernel.persistNow();
    void store.flush();
  });
  window.aether = { kernel, shell, store, bootMetrics };
  if (store.locked) {
    kernel.notify(t("The workspace is locked: changes will not be saved."), "warn");
  }

  performance.mark("aether:boot:ready");
  performance.measure("aether:boot", "aether:boot:start", "aether:boot:ready");
  bootMetrics.ready = true;

  // Decisions are not boot work either: the runner attaches once the shell is up.
  void import("@/kernel/rule-runner").then(({ attachRules }) => attachRules(kernel));

  // Live flows are a tool you switch on, not boot work.
  void import("@/kernel/live").then(({ attachLiveRecipes }) => attachLiveRecipes(kernel));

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
