import type { AppDefinition } from "@/kernel/apps";
import type { ShortcutBinding } from "@/kernel/shortcuts";
import { formatCombo } from "@/kernel/shortcuts";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";

interface HelpOptions {
  shortcuts: ShortcutBinding[];
  apps: AppDefinition[];
}

/** Native <dialog> gives focus trapping, Esc and inertness for free. */
export function openHelp({ shortcuts, apps }: HelpOptions): void {
  const existing = document.querySelector<HTMLDialogElement>("dialog.keymap-dialog");
  if (existing) closeModal(existing);

  const groups = new Map<string, ShortcutBinding[]>();
  for (const shortcut of shortcuts) {
    const list = groups.get(shortcut.group) ?? [];
    list.push(shortcut);
    groups.set(shortcut.group, list);
  }

  const closeBtn = el("button", {
    className: "btn",
    text: t("Close"),
    attrs: { type: "button", autofocus: true },
  });

  const content = el("div", { className: "keymap-content" });
  for (const [group, bindings] of groups) {
    const section = el("section", { className: "keymap-section" }, [
      el("span", { className: "micro", text: group }),
    ]);
    const list = el("div", { className: "keymap-list" });
    for (const binding of bindings) {
      list.append(
        el("div", { className: "keymap-row" }, [
          el("span", { className: "keymap-label", text: binding.label }),
          el("kbd", { className: "kbd", text: formatCombo(binding.combo) }),
        ]),
      );
    }
    section.append(list);
    content.append(section);
  }

  const moduleSection = el("section", { className: "keymap-section" }, [
    el("span", { className: "micro", text: t("Modules") }),
  ]);
  const moduleList = el("div", { className: "keymap-list" });
  apps.forEach((app, index) => {
    moduleList.append(
      el("div", { className: "keymap-row" }, [
        el("span", { className: "keymap-label", text: app.name }),
        el("kbd", { className: "kbd", text: `Alt+${index + 1}` }),
      ]),
    );
  });
  moduleSection.append(moduleList);
  content.append(moduleSection);

  const dialog = el("dialog", { className: "keymap-dialog" }, [
    el("header", { className: "keymap-head" }, [
      el("div", {}, [
        el("span", { className: "micro", text: t("Reference") }),
        el("h2", { className: "keymap-title", text: t("Keymap") }),
        el("p", {
          className: "keymap-lede",
          text: t("The intent bar is the primary control. Everything below is a faster path to the same actions."),
        }),
      ]),
      el("button", {
        className: "icon-btn",
        html: icon("close", 16),
        attrs: { type: "button", "aria-label": t("Close keymap") },
      }),
    ]),
    content,
    el("footer", { className: "keymap-foot" }, [
      el("span", {
        className: "keymap-hint",
        text: t("Type “?” while the stage is focused. Escape always closes this panel."),
      }),
      closeBtn,
    ]),
  ]);

  const close = (): void => closeModal(dialog);
  closeBtn.addEventListener("click", close);
  const headClose = dialog.querySelector<HTMLButtonElement>(".keymap-head .icon-btn");
  headClose?.addEventListener("click", close);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  openModal(dialog);
}
