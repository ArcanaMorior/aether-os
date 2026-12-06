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

  const render = (): void => {
    clear(list);
    const installed = kernel.modules.list();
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
        el("span", { className: "module-version mono", text: module.manifest.version ?? "0.0.1" }),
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
  const review = (manifest: ModuleManifest, source: string): void => {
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
    accept.addEventListener("click", () => {
      kernel.modules.install(manifest, source);
      kernel.notify(t("Installed {name}. Restart AETHER to load it.", { name: manifest.name }), "success");
      closeModal(sheet);
      sheet.remove();
      render();
    });
    document.body.append(sheet);
    openModal(sheet);
  };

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
    el("div", { className: "modules-body" }, [installBtn, list]),
  ]);

  closeBtn.addEventListener("click", () => closeModal(dialog));
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  openModal(dialog);
  render();
  void MODULE_HEADER;
}
