/**
 * First run: two ways in, no tour.
 *
 * The system's differentiators are invisible in a screenshot, so the first
 * minute is about getting the operator's own data on screen — mount a folder, or
 * start from the sample workspace that explains itself. Nothing else.
 */
import type { Kernel } from "@/kernel/kernel";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";
import "./first-run.css";

const SEEN_KEY = "aether.firstRun.v1";

export function shouldIntroduce(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === null;
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {
    // A workspace that cannot remember is not a reason to block the workspace.
  }
}

export function openFirstRun(kernel: Kernel): void {
  if (document.querySelector(".first-run-dialog")) return;

  const mountFolder = el("button", {
    className: "first-run-choice",
    attrs: { type: "button", "data-role": "first-run-mount" },
  }, [
    el("span", { className: "first-run-glyph", html: icon("external", 18) }),
    el("span", { className: "first-run-label", text: t("Open a folder I already have") }),
    el("span", {
      className: "first-run-hint",
      text: t("Mirrored in read-only: your files are not touched until you say so."),
    }),
  ]);

  const sample = el("button", {
    className: "first-run-choice",
    attrs: { type: "button", "data-role": "first-run-sample" },
  }, [
    el("span", { className: "first-run-glyph", html: icon("notes", 18) }),
    el("span", { className: "first-run-label", text: t("Start from the sample workspace") }),
    el("span", {
      className: "first-run-hint",
      text: t("One note that explains the four things this does differently."),
    }),
  ]);

  const dialog = el("dialog", { className: "first-run-dialog aether-dialog" }, [
    el("div", { className: "first-run-body" }, [
      el("span", { className: "micro", text: t("AETHER") }),
      el("h2", { className: "first-run-title", text: t("Where do we start?") }),
      el("p", {
        className: "first-run-lede",
        text: t("There is no account and no setup. One of these two, and you are working."),
      }),
      el("div", { className: "first-run-choices" }, [mountFolder, sample]),
      el("p", {
        className: "first-run-note",
        text: t("You can do both later: the folder mount lives in Files, the sample stays in /notes."),
      }),
    ]),
  ]);

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    finish();
  };

  const finish = (): void => {
    markSeen();
    document.removeEventListener("keydown", onKeydown, true);
    closeModal(dialog);
    dialog.remove();
  };

  // The native <dialog> fires `cancel`; the fallback overlay does not, so the
  // key is handled here for both.
  document.addEventListener("keydown", onKeydown, true);

  mountFolder.addEventListener("click", () => {
    finish();
    kernel.launch("files");
    kernel.notify(t("Files → Mount a folder. It will be read-only until you switch it."), "info");
  });
  sample.addEventListener("click", () => {
    finish();
    kernel.launch("notes", { path: "/notes/Welcome.md" });
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    finish();
  });

  document.body.append(dialog);
  openModal(dialog);
  mountFolder.focus();
}
