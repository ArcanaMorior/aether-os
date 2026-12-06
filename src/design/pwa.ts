import { logWarn } from "@/shared/log";

/**
 * Installability and offline plumbing.
 *
 * The service worker is registered only against a production build: in dev the
 * modules are served unbundled and a cache in front of them is a debugging trap.
 * The install prompt is captured because the browser fires it once, before
 * anyone has clicked anything.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let watched = false;

export type InstallResult = "accepted" | "dismissed" | "unavailable" | "installed";

export function watchInstallPrompt(): void {
  if (watched) return;
  watched = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
  });
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function canInstall(): boolean {
  return deferred !== null && !isStandalone();
}

export async function promptInstall(): Promise<InstallResult> {
  if (isStandalone()) return "installed";
  if (!deferred) return "unavailable";
  const event = deferred;
  deferred = null;
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === "accepted" ? "accepted" : "dismissed";
}

/**
 * Registers the service worker for the current base path. Failures are reported
 * to the caller instead of thrown: an offline upgrade is not worth a broken
 * boot.
 */
export async function registerServiceWorker(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    const base = import.meta.env.BASE_URL;
    const scope = new URL(base, window.location.origin).toString();
    await navigator.serviceWorker.register(`${base}sw.js`, { scope });
    return true;
  } catch (error) {
    logWarn("[aether] offline support unavailable", error);
    return false;
  }
}
