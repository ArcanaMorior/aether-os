import { isMacPlatform, modLabel, normalizeCombo } from "@/shared/util";

export interface ShortcutBinding {
  combo: string;
  label: string;
  group: string;
  handler: (event: KeyboardEvent) => void;
  /** Global actions such as the palette must also fire inside inputs. */
  allowInInput?: boolean;
  /** Hidden bindings still work but are omitted from the keymap panel. */
  hidden?: boolean;
  when?: () => boolean;
}

export function comboMatches(event: KeyboardEvent, combo: string): boolean {
  const parts = normalizeCombo(combo).split("+");
  const key = parts.pop() ?? "";
  const wantsMod = parts.includes("mod");
  const wantsAlt = parts.includes("alt");
  const wantsShift = parts.includes("shift");

  const modPressed = event.metaKey || event.ctrlKey;
  if (wantsMod !== modPressed) return false;
  if (wantsAlt !== event.altKey) return false;
  // Symbols such as "?" already require Shift on most layouts.
  const shiftedSymbol = key.length === 1 && !/[a-z0-9]/.test(key);
  if (!shiftedSymbol && wantsShift !== event.shiftKey) return false;

  const eventKey = normalizeKey(event.key);
  return eventKey === key || (key === "space" && event.code === "Space");
}

function normalizeKey(key: string): string {
  if (key === " " || key === "Spacebar") return "space";
  return key.toLowerCase();
}

export function formatCombo(combo: string): string {
  const mac = isMacPlatform();
  const parts = normalizeCombo(combo).split("+");
  const key = parts.pop() ?? "";
  const labels: string[] = [];
  if (parts.includes("mod")) labels.push(modLabel());
  if (parts.includes("alt")) labels.push(mac ? "⌥" : "Alt");
  if (parts.includes("shift")) labels.push(mac ? "⇧" : "Shift");
  labels.push(KEY_LABELS[key] ?? (key === "space" ? "Space" : key.toUpperCase()));
  return mac ? labels.join(" ") : labels.join("+");
}

const KEY_LABELS: Record<string, string> = {
  arrowright: "→",
  arrowleft: "←",
  arrowup: "↑",
  arrowdown: "↓",
  escape: "Esc",
  enter: "↵",
  space: "Space",
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export class ShortcutManager {
  private bindings: ShortcutBinding[] = [];

  register(
    combo: string,
    options: {
      handler: (event: KeyboardEvent) => void;
      label: string;
      group?: string;
      allowInInput?: boolean;
      hidden?: boolean;
      when?: () => boolean;
    },
  ): () => void {
    const binding: ShortcutBinding = {
      combo,
      label: options.label,
      group: options.group ?? "General",
      handler: options.handler,
      allowInInput: options.allowInInput ?? false,
      hidden: options.hidden ?? false,
      when: options.when,
    };
    this.bindings.push(binding);
    return () => {
      this.bindings = this.bindings.filter((item) => item !== binding);
    };
  }

  handle(event: KeyboardEvent): boolean {
    if (event.defaultPrevented) return false;
    for (const binding of this.bindings) {
      if (!comboMatches(event, binding.combo)) continue;
      if (!binding.allowInInput && isTypingTarget(event.target)) continue;
      if (binding.when && !binding.when()) continue;
      event.preventDefault();
      binding.handler(event);
      return true;
    }
    return false;
  }

  list(): ShortcutBinding[] {
    return [...this.bindings];
  }
}
