/**
 * The passphrase gate.
 *
 * It has to work before the shell exists — it runs during boot, when the stored
 * workspace is encrypted and the kernel cannot be created without the plaintext.
 * So it is a standalone dialog with its own small stylesheet, opened through the
 * same platform fallback the rest of the app uses.
 */
import { el } from "@/design/dom";
import { openModal } from "@/design/platform";
import { t } from "@/shared/i18n";
import "./unlock.css";

export type PassphraseMode = "unlock" | "set" | "remove";

export interface PassphraseOptions {
  mode: PassphraseMode;
  /** Shows the reason the dialog is up. */
  detail?: string;
}

const COPY: Record<PassphraseMode, { title: string; action: string; hint: string }> = {
  unlock: {
    title: t("Unlock the workspace"),
    action: t("Unlock"),
    hint: t("This workspace is encrypted at rest. The passphrase is never stored."),
  },
  set: {
    title: t("Encrypt the workspace"),
    action: t("Encrypt"),
    hint: t("Choose a passphrase of at least 8 characters. It cannot be recovered."),
  },
  remove: {
    title: t("Remove encryption"),
    action: t("Remove"),
    hint: t("Enter the passphrase once more to write the workspace back in plaintext."),
  },
};

/**
 * Resolves the passphrase, or null when the user cancels — cancelling an unlock
 * means "start empty this session", never "destroy what is stored".
 */
export function askPassphrase(options: PassphraseOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const copy = COPY[options.mode];
    let settled = false;

    const input = el("input", {
      className: "input unlock-input",
      attrs: {
        type: "password",
        autocomplete: "current-password",
        "aria-label": t("Passphrase"),
        placeholder: t("Passphrase"),
        "data-role": "passphrase",
      },
    });
    const repeat = el("input", {
      className: "input unlock-input",
      attrs: {
        type: "password",
        autocomplete: "new-password",
        "aria-label": t("Repeat the passphrase"),
        placeholder: t("Repeat the passphrase"),
        "data-role": "passphrase-repeat",
      },
    });
    if (options.mode !== "set") repeat.hidden = true;

    const error = el("p", { className: "unlock-error micro", text: "" });
    const submit = el("button", {
      className: "btn btn--primary",
      text: copy.action,
      attrs: { type: "submit", "data-role": "unlock-submit" },
    });
    const cancel = el("button", {
      className: "btn",
      text: t("Cancel"),
      attrs: { type: "button", "data-role": "unlock-cancel" },
    });

    const dialog = el("dialog", { className: "aether-dialog unlock-dialog" }, [
      el("form", { className: "unlock-form" }, [
        el("span", { className: "micro", text: "AETHER" }),
        el("h2", { className: "unlock-title", text: copy.title }),
        el("p", { className: "unlock-hint", text: options.detail ?? copy.hint }),
        input,
        repeat,
        error,
        el("div", { className: "unlock-actions" }, [cancel, submit]),
      ]),
    ]);

    const finish = (value: string | null): void => {
      if (settled) return;
      settled = true;
      dialog.remove();
      resolve(value);
    };

    dialog.querySelector("form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value;
      if (options.mode === "set") {
        if (value.trim().length < 8) {
          error.textContent = t("Use at least 8 characters.");
          return;
        }
        if (value !== repeat.value) {
          error.textContent = t("The two passphrases differ.");
          return;
        }
      } else if (!value) {
        error.textContent = t("The passphrase cannot be empty.");
        return;
      }
      finish(value);
    });
    cancel.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(null);
    });

    document.body.append(dialog);
    openModal(dialog);
    input.focus();
  });
}
