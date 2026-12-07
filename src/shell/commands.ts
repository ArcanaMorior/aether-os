import type { Kernel } from "@/kernel/kernel";
import type { Settings } from "@/shared/types";
import type { ShortcutManager } from "@/kernel/shortcuts";
import { t } from "@/shared/i18n";
import { MODE_ALIASES, MODE_HINTS, MODE_LABELS } from "./appearance";
import type { CommandBar } from "./command-bar";
import { openKeymapLazy, openPipeboardLazy, openPresetsLazy, openTimelineLazy } from "./overlays";

import { formatBytes } from "@/shared/util";
import { AETHER_VERSION } from "@/kernel/kernel";
import { browserStore } from "@/shared/storage";


/** Shell capabilities the keymap and the intent registry are allowed to call. */
export interface ShellActions {
  toggleTheme: () => void;
  cycleMode: (direction?: 1 | -1) => void;
  setMode: (mode: Settings["mode"]) => void;
  cycleModule: (direction: 1 | -1) => void;
  openKeymap: () => void;
  describeLink: () => void;
}

export interface CommandWiring {
  kernel: Kernel;
  commandBar: CommandBar;
  shortcuts: ShortcutManager;
  actions: ShellActions;
}

/** Registers the global keymap and returns the remover for the window listener. */
export function bindShortcuts(wiring: CommandWiring): () => void {
  const { kernel, commandBar, shortcuts, actions } = wiring;
  const apps = kernel.listApps();
  shortcuts.register("mod+k", {
    label: t("Focus intent bar"),
    group: "System",
    allowInInput: true,
    handler: () => commandBar.focus(),
  });
  shortcuts.register("mod+shift+t", {
    label: t("Toggle light / dark"),
    group: "Appearance",
    allowInInput: true,
    handler: () => actions.toggleTheme(),
  });
  shortcuts.register("mod+w", {
    label: t("Close active module"),
    group: "Processes",
    allowInInput: true,
    handler: () => {
      if (!kernel.closeApp()) kernel.notify(t("No module is open."), "warn");
    },
  });
  shortcuts.register("alt+arrowright", {
    label: t("Next module"),
    group: "Navigation",
    handler: () => actions.cycleModule(1),
  });
  shortcuts.register("alt+arrowleft", {
    label: t("Previous module"),
    group: "Navigation",
    handler: () => actions.cycleModule(-1),
  });
  shortcuts.register("alt+m", {
    label: t("Cycle intent mode"),
    group: "Workspace",
    allowInInput: true,
    handler: () => actions.cycleMode(),
  });
  shortcuts.register("alt+p", {
    label: t("Open pipeboard"),
    group: "Workspace",
    allowInInput: true,
    handler: () => void openPipeboardLazy(kernel),
  });
  shortcuts.register("alt+t", {
    label: t("Open time travel"),
    group: "Workspace",
    allowInInput: true,
    handler: () => void openTimelineLazy(kernel),
  });
  shortcuts.register("?", {
    label: t("Show keymap"),
    group: "System",
    handler: () => actions.openKeymap(),
  });
  apps.forEach((app, index) => {
    shortcuts.register(`alt+${index + 1}`, {
      label: t("Open {name}", { name: app.name }),
      group: "Modules",
      hidden: true,
      allowInInput: true,
      handler: () => kernel.launch(app.id),
    });
  });

  const onKeydown = (event: KeyboardEvent): void => {
    shortcuts.handle(event);
  };
  window.addEventListener("keydown", onKeydown);
  return () => window.removeEventListener("keydown", onKeydown);
}

export function openKeymap(wiring: CommandWiring): void {
  void openKeymapLazy({
    shortcuts: wiring.shortcuts.list().filter((binding) => !binding.hidden),
    apps: wiring.kernel.listApps(),
    notify: (message) => wiring.kernel.notify(message, "error"),
  });
}

/**
 * A verified bundle waiting for its second confirmation. Replacing a workspace
 * is destructive, so the first run only reports what it found.
 */
interface ArmedBundle {
  raw: string;
  origin: string;
  createdAt: number;
  files: number;
  at: number;
}

let armedBundle: ArmedBundle | null = null;
const ARM_WINDOW_MS = 30_000;

/** Registers every shell-owned intent in the command bar's registry. */
export function registerIntents(wiring: CommandWiring): void {
  const { kernel, actions } = wiring;
  kernel.intents.register({
    id: "system:keymap",
    title: t("Show keyboard shortcuts"),
    detail: t("Complete keymap for the shell"),
    group: "System",
    glyph: "keyboard",
    keywords: ["keys", "keymap", "help", "reference"],
    shortcut: "?",
    priority: 46,
    run: () => actions.openKeymap(),
  });
  kernel.intents.register({
    id: "navigation:next",
    title: t("Next module"),
    group: "Processes",
    glyph: "arrow-right",
    keywords: ["cycle", "switch", "next"],
    shortcut: "Alt+ArrowRight",
    priority: 24,
    run: () => actions.cycleModule(1),
  });
  kernel.intents.register({
    id: "navigation:previous",
    title: t("Previous module"),
    group: "Processes",
    glyph: "chevron-right",
    keywords: ["cycle", "switch", "back"],
    shortcut: "Alt+ArrowLeft",
    priority: 22,
    run: () => actions.cycleModule(-1),
  });
  kernel.intents.register({
    id: "system:pipes",
    title: t("Open pipeboard"),
    detail: t("Link a module output to another module input"),
    group: "Workspace",
    glyph: "link",
    keywords: ["pipe", "link", "connect", "route", "stream", "live"],
    prefix: "pipe",
    shortcut: "Alt+P",
    priority: 44,
    run: () => void openPipeboardLazy(kernel),
  });
  kernel.intents.register({
    id: "system:timeline",
    title: t("Open time travel"),
    detail: t("Browse and restore workspace snapshots"),
    group: "Workspace",
    glyph: "clock",
    keywords: ["history", "snapshot", "restore", "undo", "redo", "timeline"],
    prefix: "time",
    shortcut: "Alt+T",
    priority: 42,
    run: () => void openTimelineLazy(kernel),
  });
  kernel.intents.register({
    id: "system:presets",
    title: t("Start from a preset"),
    detail: t("A workspace for security work, research, operations or teaching"),
    group: "Workspace",
    glyph: "grid",
    keywords: ["template", "workspace", "start", "category"],
    // `preset research` opens the picker on that card: reading is free, writing
    // still takes a click, so no verb can apply content behind a typo.
    prefix: "preset",
    prefixAliases: ["presets"],
    priority: 38,
    run: (arg) => void openPresetsLazy(kernel, arg.trim() === "" ? undefined : arg.trim()),
  });
  kernel.intents.register({
    id: "system:install",
    title: t("Install AETHER as an app"),
    detail: t("Add it to your dock or home screen and keep it offline"),
    group: "System",
    glyph: "download",
    keywords: ["install", "pwa", "app", "offline", "desktop", "home screen"],
    priority: 8,
    run: () => {
      void (async () => {
        const { canInstall, isStandalone, promptInstall } = await import("@/design/pwa");
        if (isStandalone()) {
          kernel.notify(t("AETHER is already installed."), "info");
          return;
        }
        if (!canInstall()) {
          kernel.notify(
            t("Use your browser's Install menu to add AETHER to this device."),
            "info",
          );
          return;
        }
        const result = await promptInstall();
        if (result === "accepted") kernel.notify(t("AETHER is installed."), "success");
        if (result === "dismissed") kernel.notify(t("Install dismissed."), "info");
      })();
    },
  });
  kernel.intents.register({
    id: "system:storage",
    title: t("Storage backend"),
    detail: t("Where the workspace is kept, and how big it is"),
    group: "System",
    glyph: "cpu",
    keywords: ["storage", "indexeddb", "quota", "backend", "size", "encrypted"],
    priority: 6,
    run: () => {
      void (async () => {
        const { currentStore } = await import("@/design/store");
        const store = currentStore();
        if (!store) {
          kernel.notify(t("No storage backend is active."), "warn");
          return;
        }
        const info = store.describe();
        kernel.notify(
          t("{backend} · {size} · {cipher}", {
            backend: info.backend,
            size: formatBytes(info.bytes),
            cipher: info.encrypted ? t("encrypted at rest") : t("plaintext"),
          }),
          "info",
        );
      })();
    },
  });
  kernel.intents.register({
    id: "system:encrypt",
    title: t("Encrypt the workspace at rest"),
    detail: t("Ask for a passphrase on every start; nothing is stored in the clear"),
    group: "System",
    glyph: "bolt",
    keywords: ["encrypt", "passphrase", "password", "secure", "lock", "privacy"],
    priority: 7,
    run: () => {
      void (async () => {
        const { currentStore } = await import("@/design/store");
        const store = currentStore();
        if (!store) {
          kernel.notify(t("No storage backend is active."), "warn");
          return;
        }
        const { askPassphrase } = await import("@/design/unlock");
        const passphrase = await askPassphrase({ mode: "set" });
        if (!passphrase) return;
        const ok = await store.enableEncryption(passphrase);
        kernel.notify(
          ok
            ? t("Workspace encrypted. The next start will ask for the passphrase.")
            : t("Use a passphrase of at least 8 characters."),
          ok ? "success" : "warn",
        );
      })();
    },
  });
  kernel.intents.register({
    id: "system:decrypt",
    title: t("Remove workspace encryption"),
    detail: t("Write the workspace back in plaintext"),
    group: "System",
    glyph: "alert",
    keywords: ["decrypt", "encryption", "remove", "plaintext", "unlock"],
    priority: 5,
    run: () => {
      void (async () => {
        const { currentStore } = await import("@/design/store");
        const store = currentStore();
        if (!store) {
          kernel.notify(t("No storage backend is active."), "warn");
          return;
        }
        const { askPassphrase } = await import("@/design/unlock");
        const passphrase = await askPassphrase({ mode: "remove" });
        if (!passphrase) return;
        const ok = await store.disableEncryption(passphrase);
        kernel.notify(
          ok ? t("Encryption removed.") : t("That passphrase does not open this workspace."),
          ok ? "success" : "error",
        );
      })();
    },
  });
  kernel.intents.register({
    id: "system:share",
    title: t("Share this workspace…"),
    detail: t("Export a bundle with a SHA-256 digest: origin, counts, provenance"),
    group: "System",
    glyph: "download",
    keywords: ["share", "export", "bundle", "send", "artifact", "backup", "handoff"],
    priority: 9,
    run: () => {
      void (async () => {
        const [{ createBundle, bundleFileName }, { loadIdentity }, { loadDeviceKey }, { saveTextToDisk }] =
          await Promise.all([
            import("@/kernel/bundle"),
            import("@/kernel/identity"),
            import("@/kernel/device-key"),
            import("@/design/disk"),
          ]);
        const deviceKey = await loadDeviceKey(browserStore());
        const identity = loadIdentity(browserStore());
        const recent = kernel.history
          .timeline()
          .entries.slice(-8)
          .map((entry) => entry.label);
        const bundle = await createBundle({
          state: JSON.parse(kernel.exportWorkspace()),
          identity,
          appVersion: AETHER_VERSION,
          label: t("Workspace"),
          recent,
          signer: async (payload) => ({
            key: deviceKey.publicJwk,
            sig: await deviceKey.sign(payload),
            fingerprint: deviceKey.fingerprint,
          }),
        });
        const outcome = await saveTextToDisk(bundleFileName(identity), bundle);
        const signedNote = t("signed by {fingerprint}", { fingerprint: deviceKey.fingerprint });
        if (outcome === "saved") kernel.notify(`${t("Bundle saved to disk.")} ${signedNote}`, "success");
        if (outcome === "downloaded") kernel.notify(`${t("Bundle downloaded.")} ${signedNote}`, "success");
        if (outcome === "failed") kernel.notify(t("Could not write the bundle."), "error");
      })();
    },
  });
  kernel.intents.register({
    id: "system:open-bundle",
    title: t("Open a shared workspace…"),
    detail: t("Verify its digest, then replace this workspace with it"),
    group: "System",
    glyph: "upload",
    keywords: ["open", "bundle", "import", "receive", "artifact", "verify", "share"],
    priority: 9,
    run: () => {
      void (async () => {
        if (armedBundle && Date.now() - armedBundle.at < ARM_WINDOW_MS) {
          const applied = kernel.importWorkspace(armedBundle.raw);
          const origin = armedBundle.origin;
          armedBundle = null;
          kernel.notify(
            applied.ok
              ? t("Workspace replaced with the bundle from {origin}.", { origin })
              : t("The bundle could not be imported: {error}", { error: applied.error }),
            applied.ok ? "success" : "error",
          );
          return;
        }
        armedBundle = null;

        const [{ readBundle }, { pickTextFiles }] = await Promise.all([
          import("@/kernel/bundle"),
          import("@/design/disk"),
        ]);
        const { files, cancelled } = await pickTextFiles();
        if (cancelled) return;
        const file = files.find((candidate) => candidate.name.endsWith(".json")) ?? files[0];
        if (!file) {
          kernel.notify(t("No bundle was selected."), "warn");
          return;
        }

        const read = await readBundle(file.text);
        if (!read.ok) {
          const reasons: Record<typeof read.reason, string> = {
            json: t("That file is not a bundle."),
            shape: t("The bundle is malformed."),
            version: t("The bundle was written by a newer AETHER."),
            digest: t("The bundle changed after it was signed."),
            size: t("The bundle is too large."),
            signature: t("The bundle's signature does not match its contents."),
          };
          kernel.notify(reasons[read.reason], "error");
          return;
        }

        const { manifest } = read.bundle;
        armedBundle = {
          raw: JSON.stringify(read.bundle.state),
          origin: manifest.origin.name,
          createdAt: manifest.createdAt,
          files: manifest.counts.files,
          at: Date.now(),
        };
        kernel.notify(
          read.signed
            ? t("Verified and signed by {fingerprint}: {origin}, {files} file(s). Run the command again within 30 s to replace this workspace.", {
                fingerprint: read.fingerprint ?? "?",
                origin: manifest.origin.name,
                files: manifest.counts.files,
              })
            : t("Verified, but unsigned: {origin}, {files} file(s). Run the command again within 30 s to replace this workspace.", {
                origin: manifest.origin.name,
                files: manifest.counts.files,
              }),
          read.signed ? "info" : "warn",
        );
      })();
    },
  });
  kernel.intents.register({
    id: "system:modules",
    title: t("Modules"),
    detail: t("Install, inspect and revoke what runs inside the workspace"),
    group: "System",
    glyph: "grid",
    keywords: ["modules", "extensions", "install", "platform", "capabilities", "plugins"],
    prefix: "modules",
    priority: 10,
    run: () => {
      void import("./modules-panel").then(({ openModules }) => openModules(kernel));
    },
  });
  kernel.intents.register({
    id: "system:bridge",
    title: t("Local bridge"),
    detail: t("bridge <token> pairs this workspace with the local daemon"),
    group: "System",
    glyph: "terminal",
    keywords: ["bridge", "shell", "terminal", "exec", "git", "local", "pair"],
    prefix: "bridge",
    priority: 11,
    run: (arg) => {
      void (async () => {
        const { bridgeState, pairBridge, unpairBridge } = await import("@/design/bridge");
        const token = arg.trim();
        if (!token) {
          const state = await bridgeState();
          if (!state.available) {
            kernel.notify(t("No bridge on 127.0.0.1:{port}. Start it with `node bridge/aether-bridge.mjs`.", { port: state.port }), "info");
            return;
          }
          kernel.notify(
            state.paired
              ? t("Bridge running · {count} command(s) allowed · paired.", { count: state.commands })
              : t("Bridge running · {count} command(s) allowed · not paired.", { count: state.commands }),
            state.paired ? "success" : "warn",
          );
          return;
        }
        if (token === "off" || token === "unpair") {
          unpairBridge();
          kernel.notify(t("Bridge unpaired."), "info");
          return;
        }
        const paired = pairBridge(token);
        kernel.notify(
          paired ? t("Bridge paired. Try `!ls` in the terminal.") : t("That does not look like a bridge token."),
          paired ? "success" : "warn",
        );
      })();
    },
  });
  kernel.intents.register({
    id: "system:relay",
    title: t("Join a relay room"),
    detail: t("relay <url> room <name> — share this workspace across machines"),
    group: "Workspace",
    glyph: "link",
    keywords: ["relay", "room", "remote", "machine", "share", "network"],
    prefix: "relay",
    priority: 11,
    run: (arg) => {
      const value = arg.trim();
      if (!value || value === "off" || value === "leave") {
        kernel.link.detachRelay();
        kernel.notify(t("Left the relay."), "info");
        return;
      }
      // `relay https://host:7701 room officina token abc`
      const roomMatch = /\broom\s+(\S+)/i.exec(value);
      const tokenMatch = /\btoken\s+(\S+)/i.exec(value);
      const url = value.replace(roomMatch?.[0] ?? "", "").replace(tokenMatch?.[0] ?? "", "").trim();
      const room = roomMatch?.[1] ?? "aether";
      const error = kernel.link.attachRelay(url, room, tokenMatch?.[1] ?? "");
      kernel.notify(
        error ?? t("Relay joined: {url}", { url: kernel.link.relayUrl ?? url }),
        error ? "warn" : "success",
      );
    },
  });
  kernel.intents.register({
    id: "system:split",
    title: t("Split the stage"),
    detail: t("split <module> pins it beside the active one; split off closes it"),
    group: "Workspace",
    glyph: "grid",
    keywords: ["split", "side", "pane", "two", "compare", "layout"],
    prefix: "split",
    prefixAliases: ["affianca"],
    priority: 15,
    run: (arg) => {
      const wanted = arg.trim().toLowerCase();
      if (!wanted || wanted === "off" || wanted === "close") {
        kernel.notify(t("Single surface restored."), "info");
        // The shell owns the split; the intent asks it through the bus.
        kernel.bus.emit("ui:split", { appId: null });
        return;
      }
      const app = kernel.listApps().find((candidate) => candidate.id === wanted || candidate.name.toLowerCase() === wanted);
      if (!app) {
        kernel.notify(t("No module named “{name}”.", { name: arg.trim() }), "warn");
        return;
      }
      kernel.bus.emit("ui:split", { appId: app.id });
    },
  });
  kernel.intents.register({
    id: "system:multiverse",
    title: t("Compare timelines"),
    detail: t("multiverse <branch> — see what differs and adopt it"),
    group: "Workspace",
    glyph: "layers",
    keywords: ["multiverse", "branches", "compare", "diff", "timeline", "adopt"],
    prefix: "multiverse",
    prefixAliases: ["rami"],
    priority: 12,
    run: (arg) => {
      void import("./multiverse").then(({ openMultiverse }) => openMultiverse(kernel, arg.trim()));
    },
  });
  kernel.intents.register({
    id: "system:lens",
    title: t("Pin a query as a lens"),
    detail: t("lens tag:#oggi state:open — kept in view, refreshed live"),
    group: "Workspace",
    glyph: "eye",
    keywords: ["lens", "pin", "query", "watch", "view", "saved"],
    prefix: "lens",
    prefixAliases: ["lente"],
    priority: 14,
    run: (arg) => {
      const query = arg.trim();
      if (!query) {
        const lenses = kernel.lenses.list();
        kernel.notify(
          lenses.length === 0
            ? t("No lenses yet. Try: lens tag:#oggi state:open")
            : t("{count} lens(es): {names}", {
                count: lenses.length,
                names: lenses.map((lens) => lens.name).join(", "),
              }),
          "info",
        );
        return;
      }
      if (query === "clear" || query === "off") {
        kernel.lenses.clear();
        kernel.notify(t("Lenses cleared."), "info");
        return;
      }
      const saved = kernel.lenses.save({ query });
      kernel.notify(
        typeof saved === "string" ? t("Lens refused: {error}", { error: saved }) : t("Lens pinned: {name}", { name: saved.name }),
        typeof saved === "string" ? "warn" : "success",
      );
    },
  });
  kernel.intents.register({
    id: "system:whatif",
    title: t("What would this rule have done?"),
    detail: t("Replays the timeline through a rule: matches, writes, duplicates"),
    group: "Workspace",
    glyph: "clock",
    keywords: ["whatif", "retro", "dry", "run", "rule", "history", "replay", "verify"],
    prefix: "whatif",
    prefixAliases: ["retro"],
    priority: 13,
    run: (arg) => {
      void import("./whatif").then(({ openWhatIf }) => openWhatIf(kernel, arg.trim()));
    },
  });
  kernel.intents.register({
    id: "system:why",
    title: t("Why did this change?"),
    detail: t("Every write with the rule, session or person behind it"),
    group: "System",
    glyph: "info",
    keywords: ["why", "audit", "provenance", "history", "cause", "who", "changed"],
    prefix: "why",
    prefixAliases: ["perché"],
    priority: 12,
    run: (arg) => {
      void import("./audit-panel").then(({ openAudit }) => openAudit(kernel, arg.trim()));
    },
  });
  kernel.intents.register({
    id: "system:link",
    title: t("Linked sessions"),
    detail: t("See which windows share this workspace"),
    group: "Workspace",
    glyph: "link",
    keywords: ["session", "sessions", "window", "tab", "sync", "share", "peer"],
    prefix: "link",
    priority: 39,
    run: () => actions.describeLink(),
  });
  kernel.intents.register({
    id: "system:recipe",
    title: t("Run a recipe"),
    detail: t("recipe <name> wires a saved chain"),
    group: "Workspace",
    glyph: "bolt",
    keywords: ["recipe", "pipeline", "tool", "flow", "run", "saved"],
    prefix: "recipe",
    prefixAliases: ["ricetta"],
    priority: 41,
    run: (arg) => {
      const recipes = kernel.recipes.list();
      if (recipes.length === 0) {
        kernel.notify(t("No recipes yet. Save one from the pipeboard."), "info");
        return;
      }
      const wanted = arg.trim().toLowerCase();
      const match = wanted ? kernel.recipes.find(wanted) : recipes[0];
      if (!match) {
        kernel.notify(t('No recipe matches "{name}".', { name: arg.trim() }), "warn");
        return;
      }
      const result = kernel.recipes.run(match.id, kernel.pipes);
      kernel.notify(
        result.ok
          ? t("Recipe running: {name}", { name: match.name })
          : t("Recipe failed: {error}", { error: result.error ?? "" }),
        result.ok ? "success" : "warn",
      );
    },
  });
  kernel.intents.register({
    id: "system:mode",
    title: t("Switch intent mode"),
    detail: t("deep · command · canvas"),
    group: "Workspace",
    glyph: "mode",
    keywords: ["mode", "adaptive", "deep", "command", "lab", "canvas", "focus"],
    prefix: "mode",
    prefixAliases: ["modalità", "modo"],
    shortcut: "Alt+M",
    priority: 40,
    run: (arg) => {
      const value = arg.trim().toLowerCase();
      if (!value) {
        actions.cycleMode();
        return;
      }
      const mode = MODE_ALIASES[value];
      if (!mode) {
        kernel.notify(t("Mode must be deep, command or canvas."), "warn");
        return;
      }
      actions.setMode(mode);
    },
  });
  for (const mode of ["deep", "command", "canvas"] as const) {
    kernel.intents.register({
      id: `mode:${mode}`,
      title: t("Mode: {mode}", { mode: MODE_LABELS[mode] }),
      detail: MODE_HINTS[mode],
      group: "Workspace",
      glyph: "mode",
      keywords: [mode, "mode", ...(mode === "command" ? ["lab", "terminal"] : [])],
      priority: 18,
      run: () => actions.setMode(mode),
    });
  }
}
