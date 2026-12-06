/**
 * The module panel: what is installed, what it may touch, and how to take it
 * back. The consent dialog shows the exact grant *before* anything is written:
 * in a light runtime, "the permissions are visible first" is the whole reason a
 * third-party module is acceptable at all.
 */
import type { Kernel } from "@/kernel/kernel";
import { MODULE_HEADER, parseModule, type InstalledModule, type ModuleManifest } from "@/kernel/modules";
import { describeCapabilities } from "@/kernel/module-caps";
import { clear, el, setText } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { pickTextFiles } from "@/design/disk";
import { fetchModule } from "./module-url";
import { verifyInstalled } from "./module-loader";
import { parseCatalog, planUpdates } from "@/kernel/catalog";
import { t } from "@/shared/i18n";
import "./modules-panel.css";

const DIALOG_CLASS = "modules-dialog";

export function openModules(kernel: Kernel): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);

  const list = el("div", { className: "modules-list" });
  const status = el("span", { className: "modules-status mono" });
  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close") },
  });

  /** Verification results, cached per module so a re-render does not re-sign. */
  const trust = new Map<string, string>();

  const checkTrust = (module: InstalledModule): void => {
    if (trust.has(module.manifest.id)) return;
    trust.set(module.manifest.id, t("checking…"));
    void verifyInstalled(kernel, module).then((result) => {
      trust.set(
        module.manifest.id,
        result.ok ? t("signed · {fingerprint}", { fingerprint: result.fingerprint ?? "" }) : (result.reason ?? t("not signed")),
      );
      render();
    });
  };

  const render = (): void => {
    clear(list);
    const installed = kernel.modules.list();
    for (const module of installed) checkTrust(module);
    setText(status, t("{count} installed", { count: installed.length }));
    if (installed.length === 0) {
      list.append(
        el("p", {
          className: "modules-empty faint",
          text: t("Nothing installed yet. A module is a single .js file with an aether-module header."),
        }),
      );
      return;
    }
    for (const module of installed) list.append(row(module));
  };

  const row = (module: InstalledModule): HTMLElement => {
    const caps = describeCapabilities(module.manifest.capabilities);
    const toggle = el("button", {
      className: "icon-btn",
      html: icon(module.enabled ? "bolt" : "dot", 13),
      attrs: {
        type: "button",
        "aria-pressed": String(module.enabled),
        title: module.enabled ? t("Disable") : t("Enable"),
        "data-role": "module-toggle",
      },
    });
    toggle.addEventListener("click", () => {
      // `setEnabled` mutates the record, so read the intent before flipping it.
      const next = !module.enabled;
      kernel.modules.setEnabled(module.manifest.id, next);
      kernel.notify(
        next
          ? t("Module enabled: {name} (takes effect on next start)", { name: module.manifest.name })
          : t("Module disabled: {name} (takes effect on next start)", { name: module.manifest.name }),
        "info",
      );
      render();
    });

    const remove = el("button", {
      className: "icon-btn",
      html: icon("trash", 13),
      attrs: { type: "button", "aria-label": t("Remove {name}", { name: module.manifest.name }), "data-role": "module-remove" },
    });
    remove.addEventListener("click", () => {
      kernel.modules.remove(module.manifest.id);
      kernel.notify(t("Module removed: {name}", { name: module.manifest.name }), "info");
      render();
    });

    return el("div", { className: "module-row", dataset: { enabled: String(module.enabled) } }, [
      el("div", { className: "module-main" }, [
        el("span", { className: "module-name", text: module.manifest.name }),
        el("span", {
          className: "module-version mono truncate",
          text: module.origin ?? module.manifest.version ?? "0.0.1",
          attrs: { title: module.origin ?? "" },
        }),
        el("span", {
          className: "module-trust mono truncate",
          text: trust.get(module.manifest.id) ?? t("not signed"),
          attrs: { "data-role": "module-trust", title: trust.get(module.manifest.id) ?? "" },
          dataset: { signed: String(Boolean(module.manifest.signedBy)) },
        }),
      ]),
      el("div", { className: "module-caps" }, caps.map((cap) => el("span", { className: "module-cap mono", text: cap }))),
      el("span", { className: "module-bytes mono", text: `${Math.round(module.bytes / 1024)} KB` }),
      toggle,
      remove,
    ]);
  };

  /**
   * Consent, not a confirmation: the grant is shown in full, and the file is
   * written only if the operator accepts it.
   */
  const review = (manifest: ModuleManifest, source: string, origin?: string): void => {
    const caps = describeCapabilities(manifest.capabilities);
    const accept = el("button", {
      className: "btn btn--primary",
      html: `${icon("check", 13)}<span>${t("Install")}</span>`,
      attrs: { type: "button", "data-role": "module-install-confirm" },
    });
    const cancel = el("button", {
      className: "btn",
      text: t("Cancel"),
      attrs: { type: "button" },
    });
    const sheet = el("dialog", { className: "modules-consent aether-dialog" }, [
      el("div", { className: "consent-body" }, [
        el("span", { className: "micro", text: t("Install a module") }),
        el("h3", { className: "consent-title", text: manifest.name }),
        el("p", { className: "consent-lede", text: t("It will be able to:") }),
        el("ul", { className: "consent-caps" }, caps.map((cap) => el("li", { className: "mono", text: cap }))),
        el("p", {
          className: "consent-note",
          text: t("Anything outside this list is refused by the kernel, and every write it makes is attributed to it in `why`."),
        }),
        el("div", { className: "consent-actions" }, [cancel, accept]),
      ]),
    ]);
    cancel.addEventListener("click", () => {
      closeModal(sheet);
      sheet.remove();
    });
    if (origin) {
      sheet.querySelector(".consent-body")?.insertBefore(
        el("p", { className: "consent-origin mono truncate", text: origin, attrs: { title: origin } }),
        sheet.querySelector(".consent-actions"),
      );
    }
    accept.addEventListener("click", () => {
      kernel.modules.install(manifest, source, origin);
      kernel.notify(t("Installed {name}. Restart AETHER to load it.", { name: manifest.name }), "success");
      closeModal(sheet);
      sheet.remove();
      render();
    });
    document.body.append(sheet);
    openModal(sheet);
  };

  const urlBtn = el("button", {
    className: "btn btn--sm",
    html: `${icon("external", 12)}<span>${t("Install from URL…")}</span>`,
    attrs: { type: "button", "data-role": "module-url" },
  });
  urlBtn.addEventListener("click", () => {
    const input = el("input", {
      className: "input",
      attrs: {
        type: "url",
        placeholder: "https://example.com/kanban.aether-module.js",
        "aria-label": t("Module URL"),
        "data-role": "module-url-input",
        spellcheck: "false",
      },
    });
    const error = el("p", { className: "consent-error micro" });
    const go = el("button", {
      className: "btn btn--primary",
      html: `${icon("download", 12)}<span>${t("Fetch")}</span>`,
      attrs: { type: "button", "data-role": "module-url-fetch" },
    });
    const cancel = el("button", { className: "btn", text: t("Cancel"), attrs: { type: "button" } });
    const sheet = el("dialog", { className: "modules-consent aether-dialog" }, [
      el("div", { className: "consent-body" }, [
        el("span", { className: "micro", text: t("Install from URL") }),
        el("h3", { className: "consent-title", text: t("Paste a module URL") }),
        el("p", {
          className: "consent-lede",
          text: t("The file is fetched, its grant shown, and only then written into the workspace."),
        }),
        input,
        error,
        el("div", { className: "consent-actions" }, [cancel, go]),
      ]),
    ]);
    cancel.addEventListener("click", () => {
      closeModal(sheet);
      sheet.remove();
    });
    go.addEventListener("click", () => {
      void (async () => {
        go.disabled = true;
        const result = await fetchModule({ url: input.value });
        go.disabled = false;
        if (!result.ok) {
          error.textContent = result.error;
          return;
        }
        closeModal(sheet);
        sheet.remove();
        review(result.manifest, result.source, result.url);
      })();
    });
    document.body.append(sheet);
    openModal(sheet);
    input.focus();
  });

  /** Catalog: fetch a JSON list, show what is newer, show what it would gain. */
  const checkUpdates = (): void => {
    const input = el("input", {
      className: "input",
      attrs: {
        type: "url",
        placeholder: "https://example.com/aether-catalog.json",
        "aria-label": t("Catalog URL"),
        "data-role": "catalog-url",
        spellcheck: "false",
      },
    });
    const list = el("div", { className: "catalog-list" });
    const status = el("p", { className: "consent-error micro" });
    const check = el("button", {
      className: "btn btn--primary",
      html: `${icon("download", 12)}<span>${t("Check")}</span>`,
      attrs: { type: "button", "data-role": "catalog-check" },
    });
    const close = el("button", { className: "btn", text: t("Close"), attrs: { type: "button" } });
    const sheet = el("dialog", { className: "modules-consent aether-dialog" }, [
      el("div", { className: "consent-body" }, [
        el("span", { className: "micro", text: t("Catalog") }),
        el("h3", { className: "consent-title", text: t("Check for updates") }),
        el("p", {
          className: "consent-lede",
          text: t("A catalog is a JSON list. Updating never hides a capability: you see what the new version gains before it is installed."),
        }),
        input,
        check,
        status,
        list,
        el("div", { className: "consent-actions" }, [close]),
      ]),
    ]);
    close.addEventListener("click", () => {
      closeModal(sheet);
      sheet.remove();
    });
    check.addEventListener("click", () => {
      void (async () => {
        status.textContent = "";
        list.replaceChildren();
        if (!input.value.trim()) {
          status.textContent = t("Paste a catalog URL first.");
          return;
        }
        try {
          const response = await fetch(input.value.trim());
          if (!response.ok) {
            status.textContent = t("The catalog answered {status}.", { status: String(response.status) });
            return;
          }
          const parsed = parseCatalog(await response.text());
          if (!parsed.ok) {
            status.textContent = parsed.error;
            return;
          }
          const updates = planUpdates(parsed.catalog, kernel.modules.list());
          if (updates.length === 0) {
            status.textContent = t("Everything is up to date.");
            return;
          }
          for (const update of updates) {
            const row = el("div", { className: "catalog-row" }, [
              el("span", { className: "module-name", text: update.name }),
              el("span", { className: "mono faint", text: `${update.from} → ${update.to}` }),
              el("span", {
                className: "catalog-delta mono",
                text:
                  update.delta.added.length === 0 && update.delta.removed.length === 0
                    ? t("same grant")
                    : `+${update.delta.added.join(", ") || "—"} / -${update.delta.removed.join(", ") || "—"}`,
                dataset: { grows: String(update.delta.added.length > 0) },
              }),
            ]);
            const apply = el("button", {
              className: "btn btn--sm",
              text: t("Update"),
              attrs: { type: "button", "data-role": "catalog-update", "data-id": update.id },
            });
            apply.addEventListener("click", () => {
              void (async () => {
                const fetched = await fetchModule({ url: update.url });
                if (!fetched.ok) {
                  status.textContent = fetched.error;
                  return;
                }
                closeModal(sheet);
                sheet.remove();
                review(fetched.manifest, fetched.source, fetched.url);
              })();
            });
            row.append(apply);
            list.append(row);
          }
        } catch (error) {
          status.textContent = `${t("Could not fetch the catalog")}: ${(error as Error).message}`;
        }
      })();
    });
    document.body.append(sheet);
    openModal(sheet);
    input.focus();
  };

  const updatesBtn = el("button", {
    className: "btn btn--sm",
    html: `${icon("refresh", 12)}<span>${t("Check for updates…")}</span>`,
    attrs: { type: "button", "data-role": "catalog-check-open" },
  });
  updatesBtn.addEventListener("click", checkUpdates);

  const installBtn = el("button", {
    className: "btn btn--sm",
    html: `${icon("upload", 12)}<span>${t("Install a module…")}</span>`,
    attrs: { type: "button", "data-role": "module-install" },
  });
  installBtn.addEventListener("click", () => {
    void (async () => {
      const { files, cancelled } = await pickTextFiles();
      if (cancelled || files.length === 0) return;
      const file = files[0];
      if (!file) return;
      const parsed = parseModule(file.text);
      if (!parsed.ok) {
        kernel.notify(t("Not a module: {error}", { error: parsed.error }), "warn");
        return;
      }
      review(parsed.manifest, file.text);
    })();
  });

  const dialog = el("dialog", { className: `${DIALOG_CLASS} aether-dialog` }, [
    el("header", { className: "modules-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Platform") }),
        el("h2", { className: "modules-title", text: t("Modules") }),
        el("p", {
          className: "modules-lede",
          text: t("Installed code runs with the capabilities it declares — and only those."),
        }),
      ]),
      el("div", { className: "modules-head-tools" }, [status, closeBtn]),
    ]),
    el("div", { className: "modules-body" }, [
      el("div", { className: "modules-actions" }, [installBtn, urlBtn, updatesBtn]),
      list,
    ]),
  ]);

  closeBtn.addEventListener("click", () => closeModal(dialog));
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  render();
  void MODULE_HEADER;
}
