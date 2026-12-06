import type { Kernel } from "@/kernel/kernel";
import type { ToastTone } from "@/shared/types";
import { el } from "@/design/dom";
import { icon } from "@/design/icons";

const TONE_GLYPH: Record<ToastTone, string> = {
  info: "info",
  success: "check",
  warn: "alert",
  error: "alert",
};

const TOAST_LIFETIME = 4200;

export class ToastStack {
  readonly element = el("div", {
    className: "toast-stack",
    attrs: { role: "status", "aria-live": "polite", "aria-relevant": "additions" },
  });

  private readonly off: () => void;
  private readonly timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  constructor(kernel: Kernel) {
    this.off = kernel.bus.on("toast", ({ message, tone }) => this.push(message, tone));
  }

  push(message: string, tone: ToastTone): void {
    while (this.element.childElementCount >= 3) {
      const oldest = this.element.firstElementChild;
      if (!(oldest instanceof HTMLElement)) {
        oldest?.remove();
        continue;
      }
      // Evict synchronously. dismiss() only removes after its leave animation,
      // so using it here would leave the count unchanged and loop forever.
      const timer = this.timers.get(oldest);
      if (timer !== undefined) clearTimeout(timer);
      this.timers.delete(oldest);
      oldest.remove();
    }

    const close = el("button", {
      className: "toast-close",
      html: icon("close", 12),
      attrs: { type: "button", "aria-label": "Dismiss notification" },
    });
    const toast = el("div", { className: "toast", dataset: { tone } }, [
      el("span", { className: "toast-glyph", html: icon(TONE_GLYPH[tone], 15) }),
      el("div", { className: "toast-body" }, [
        el("span", { className: "toast-message", text: message }),
        el("span", { className: "toast-tone micro", text: tone }),
      ]),
      close,
    ]);
    close.addEventListener("click", () => this.dismiss(toast));
    this.element.append(toast);
    const timer = setTimeout(() => this.dismiss(toast), TOAST_LIFETIME);
    this.timers.set(toast, timer);
  }

  private dismiss(toast: HTMLElement): void {
    const timer = this.timers.get(toast);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(toast);
    if (!toast.isConnected) return;
    toast.dataset.leaving = "true";
    setTimeout(() => toast.remove(), 160);
  }

  dispose(): void {
    this.off();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
