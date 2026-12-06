/**
 * Theme packs are pure token overlays on top of `tokens.css`. They never touch
 * kernel state: the shell applies the active pack with the resolved appearance,
 * and the choice is stored locally by the design layer.
 *
 * To add a pack, append a ThemePack to THEME_PACKS. No other file must change.
 */

export type Appearance = "light" | "dark";

export const THEME_TOKEN_KEYS = [
  "--bg",
  "--bg-deep",
  "--surface",
  "--surface-2",
  "--surface-3",
  "--surface-raised",
  "--ink",
  "--ink-2",
  "--ink-3",
  "--ink-inverse",
  "--line",
  "--line-strong",
  "--grid-line",
  "--selection",
  "--code-bg",
] as const;

export type ThemeToken = (typeof THEME_TOKEN_KEYS)[number];
export type TokenMap = Partial<Record<ThemeToken, string>>;

export interface ThemePack {
  id: string;
  label: string;
  description: string;
  dark: TokenMap;
  light: TokenMap;
}

const STORAGE_KEY = "aether.theme.pack";
const DEFAULT_PACK = "aether";

export const THEME_PACKS: ThemePack[] = [
  {
    id: "aether",
    label: "Aether",
    description: "Warm graphite and bone. The original calibration.",
    dark: {},
    light: {},
  },
  {
    id: "contrast",
    label: "Contrast",
    description: "Maximum separation for low-quality panels and bright rooms.",
    dark: {
      "--bg": "#050506",
      "--bg-deep": "#000000",
      "--surface": "#0c0c0e",
      "--surface-2": "#141417",
      "--surface-3": "#1e1e23",
      "--surface-raised": "#111114",
      "--ink": "#ffffff",
      "--ink-2": "#c9c5bc",
      "--ink-3": "#8b877f",
      "--line": "rgba(255,255,255,0.18)",
      "--line-strong": "rgba(255,255,255,0.34)",
      "--grid-line": "rgba(255,255,255,0.06)",
      "--selection": "rgba(255,255,255,0.24)",
      "--code-bg": "rgba(255,255,255,0.09)",
    },
    light: {
      "--bg": "#ffffff",
      "--bg-deep": "#f0eee8",
      "--surface": "#ffffff",
      "--surface-2": "#f6f4ee",
      "--surface-3": "#e9e5db",
      "--surface-raised": "#ffffff",
      "--ink": "#000000",
      "--ink-2": "#3a372f",
      "--ink-3": "#6d675c",
      "--line": "rgba(0,0,0,0.2)",
      "--line-strong": "rgba(0,0,0,0.4)",
      "--grid-line": "rgba(0,0,0,0.07)",
      "--selection": "rgba(0,0,0,0.2)",
      "--code-bg": "rgba(0,0,0,0.07)",
    },
  },
  {
    id: "paper",
    label: "Paper",
    description: "Warm editorial stock, easier on long reading sessions.",
    dark: {
      "--bg": "#12100c",
      "--bg-deep": "#0b0906",
      "--surface": "#191611",
      "--surface-2": "#211d16",
      "--surface-3": "#2a251c",
      "--surface-raised": "#1c1812",
      "--ink": "#f4ecda",
      "--ink-2": "#b6ab96",
      "--ink-3": "#8f8572",
      "--line": "rgba(244,236,218,0.12)",
      "--line-strong": "rgba(244,236,218,0.22)",
      "--grid-line": "rgba(244,236,218,0.04)",
      "--selection": "rgba(244,236,218,0.2)",
      "--code-bg": "rgba(244,236,218,0.07)",
    },
    light: {
      "--bg": "#f5efe1",
      "--bg-deep": "#eae1cf",
      "--surface": "#fffbf2",
      "--surface-2": "#f7efdf",
      "--surface-3": "#ece1ce",
      "--surface-raised": "#fffdf7",
      "--ink": "#211b12",
      "--ink-2": "#5f5443",
      "--ink-3": "#756a56",
      "--line": "rgba(33,27,18,0.14)",
      "--line-strong": "rgba(33,27,18,0.27)",
      "--grid-line": "rgba(33,27,18,0.05)",
      "--selection": "rgba(33,27,18,0.16)",
      "--code-bg": "rgba(33,27,18,0.06)",
    },
  },
  {
    id: "blueprint",
    label: "Blueprint",
    description: "Cool drafting-table surfaces for technical work.",
    dark: {
      "--bg": "#070b0f",
      "--bg-deep": "#030609",
      "--surface": "#0d1319",
      "--surface-2": "#131b23",
      "--surface-3": "#1a242e",
      "--surface-raised": "#101820",
      "--ink": "#e6f0f7",
      "--ink-2": "#9aabb8",
      "--ink-3": "#7d8e9e",
      "--line": "rgba(230,240,247,0.11)",
      "--line-strong": "rgba(230,240,247,0.22)",
      "--grid-line": "rgba(230,240,247,0.04)",
      "--selection": "rgba(230,240,247,0.18)",
      "--code-bg": "rgba(230,240,247,0.07)",
    },
    light: {
      "--bg": "#edf3f6",
      "--bg-deep": "#dfe8ed",
      "--surface": "#f9fcfd",
      "--surface-2": "#eef4f7",
      "--surface-3": "#dfe9ee",
      "--surface-raised": "#ffffff",
      "--ink": "#0c161d",
      "--ink-2": "#40525f",
      "--ink-3": "#5c6e7a",
      "--line": "rgba(12,22,29,0.13)",
      "--line-strong": "rgba(12,22,29,0.26)",
      "--grid-line": "rgba(12,22,29,0.05)",
      "--selection": "rgba(12,22,29,0.16)",
      "--code-bg": "rgba(12,22,29,0.06)",
    },
  },
];

export function getThemePack(id: string): ThemePack {
  const found = THEME_PACKS.find((pack) => pack.id === id);
  if (found) return found;
  const fallback = THEME_PACKS[0];
  if (!fallback) throw new Error("AETHER: no theme packs are registered");
  return fallback;
}

/** Pure: the exact token values a pack applies for an appearance. */
export function themeTokens(id: string, appearance: Appearance): TokenMap {
  return { ...getThemePack(id)[appearance] };
}

export function getSavedThemePack(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && THEME_PACKS.some((pack) => pack.id === saved) ? saved : DEFAULT_PACK;
  } catch {
    return DEFAULT_PACK;
  }
}

export function saveThemePack(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, getThemePack(id).id);
  } catch {
    // Persistence is optional; the pack still applies for this session.
  }
}

/**
 * Clears previous overrides, then applies the pack for the current appearance.
 * Returns the active pack so callers can update their own UI.
 */
export function applyThemePack(id: string, appearance: Appearance): ThemePack {
  const pack = getThemePack(id);
  if (typeof document === "undefined") return pack;
  const root = document.documentElement;
  for (const token of THEME_TOKEN_KEYS) root.style.removeProperty(token);
  const tokens = pack[appearance];
  for (const token of THEME_TOKEN_KEYS) {
    const value = tokens[token];
    if (value) root.style.setProperty(token, value);
  }
  root.dataset.pack = pack.id;
  return pack;
}
