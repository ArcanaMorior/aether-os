/**
 * Platform fallbacks. AETHER targets modern evergreen browsers, but the two
 * features that degrade most visibly on older engines are <dialog> and the
 * async clipboard. Both get a small, safe fallback here instead of a polyfill
 * bundle.
 */

type Modal = HTMLDialogElement;

interface FallbackState {
  dialog: Modal;
  backdrop: HTMLElement;
  onKeydown: (event: KeyboardEvent) => void;
  returnFocus: HTMLElement | null;
  previousOverflow: string;
}

let fallback: FallbackState | null = null;

function isNativeDialog(dialog: Modal): boolean {
  return typeof dialog.showModal === "function";
}

export function isDialogOpen(dialog: Modal): boolean {
  return dialog.hasAttribute("open");
}

/** Opens a dialog, with a focus-trapped overlay when showModal is missing. */
export function openModal(dialog: Modal): void {
  if (isDialogOpen(dialog)) return;

  if (isNativeDialog(dialog)) {
    try {
      dialog.showModal();
      return;
    } catch {
      // Fall through: showModal can throw if the element is detached.
    }
  }

  if (fallback) closeModal(fallback.dialog);

  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const backdrop = document.createElement("div");
  backdrop.className = "dialog-backdrop";
  backdrop.addEventListener("click", () => closeModal(dialog));

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeModal(dialog);
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = getFocusable(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const previousOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  document.body.append(backdrop);
  dialog.dataset.fallback = "open";
  dialog.setAttribute("open", "");
  document.addEventListener("keydown", onKeydown, true);

  fallback = { dialog, backdrop, onKeydown, returnFocus, previousOverflow };
  const focusables = getFocusable(dialog);
  (focusables[0] ?? dialog).focus({ preventScroll: true });
}

/** Closes a dialog regardless of native support. Fires the close event. */
export function closeModal(dialog: Modal): void {
  if (isNativeDialog(dialog) && typeof dialog.close === "function") {
    if (dialog.open) dialog.close();
    return;
  }

  if (!isDialogOpen(dialog)) return;
  dialog.removeAttribute("open");

  if (fallback && fallback.dialog === dialog) {
    fallback.backdrop.remove();
    document.removeEventListener("keydown", fallback.onKeydown, true);
    document.documentElement.style.overflow = fallback.previousOverflow;
    fallback.returnFocus?.focus({ preventScroll: true });
    fallback = null;
  }
  dialog.dispatchEvent(new Event("close"));
}

function getFocusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.offsetParent !== null || element === root);
}

/** Clipboard with a legacy selection fallback when the async API is denied. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied or insecure context: try the legacy path.
  }

  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.setAttribute("aria-hidden", "true");
  helper.className = "clipboard-helper";
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.append(helper);
  helper.select();
  helper.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    helper.remove();
    previousFocus?.focus({ preventScroll: true });
  }
  return ok;
}
