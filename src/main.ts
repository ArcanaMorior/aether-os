import "./design/tokens.css";
import "./design/base.css";
import { Kernel } from "@/kernel/kernel";
import { registerApps } from "@/apps/registry";
import { Shell } from "@/shell/shell";
import { browserStore } from "@/shared/storage";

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

declare global {
  interface Window {
    aether?: { kernel: Kernel; shell: Shell };
  }
}

window.aether = { kernel, shell };
