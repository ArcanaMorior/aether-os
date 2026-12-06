/**
 * Pure WCAG contrast math used by tests and design tooling. It deliberately
 * accepts only solid hex colours: tokens that are rgba overlays are not text
 * colours and must be checked against the surface they sit on visually.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(input: string): Rgb | null {
  const value = input.trim();
  if (!HEX.test(value)) return null;
  const raw = value.slice(1);
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((char) => char + char)
          .join("")
      : raw;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((channel) => Number.isNaN(channel))) return null;
  return { r, g, b };
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color: Rgb): number {
  return (
    0.2126 * channelLuminance(color.r) +
    0.7152 * channelLuminance(color.g) +
    0.0722 * channelLuminance(color.b)
  );
}

/** WCAG 2.x contrast ratio between two solid colours, 1–21. */
export function contrastRatio(foreground: string, background: string): number {
  const a = parseHex(foreground);
  const b = parseHex(background);
  if (!a || !b) {
    throw new Error(`Contrast needs solid hex colours, got "${foreground}" / "${background}"`);
  }
  const [first = 0, second = 0] = [relativeLuminance(a), relativeLuminance(b)].sort(
    (x, y) => y - x,
  );
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export type WcagGrade = "AAA" | "AA" | "AA Large" | "Fail";

/** Normal text needs 4.5:1; large text (18.66px bold or 24px) needs 3:1. */
export function wcagGrade(ratio: number, largeText = false): WcagGrade {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (largeText && ratio >= 3) return "AA Large";
  return "Fail";
}

export function minimumRatio(largeText = false): number {
  return largeText ? 3 : 4.5;
}
