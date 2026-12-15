import type { Appearance, ThemePref } from "./types";

const CACHE_KEY = "nori.appearance.v1";

function resolveTheme(pref: ThemePref): "light" | "dark" {
  if (pref === "light" || pref === "dark") return pref;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function readCache(): Appearance | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Appearance>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      theme:
        parsed.theme === "light" || parsed.theme === "dark" ? parsed.theme : "system",
      accent:
        parsed.accent === "indigo" ||
        parsed.accent === "emerald" ||
        parsed.accent === "amber" ||
        parsed.accent === "coral"
          ? parsed.accent
          : "blue",
      font_family:
        parsed.font_family === "serif" || parsed.font_family === "mono"
          ? parsed.font_family
          : "system",
      editor_font_size:
        typeof parsed.editor_font_size === "number"
          ? Math.min(18, Math.max(14, Math.round(parsed.editor_font_size)))
          : 16,
      dark_shade:
        parsed.dark_shade === "midnight" ||
        parsed.dark_shade === "warm_charcoal" ||
        parsed.dark_shade === "black"
          ? parsed.dark_shade
          : "graphite",
      light_shade:
        parsed.light_shade === "white" ||
        parsed.light_shade === "sage" ||
        parsed.light_shade === "mist"
          ? parsed.light_shade
          : "paper",
    };
  } catch {
    return null;
  }
}

export function applyAppearance(appearance: Appearance): void {
  const root = document.documentElement;
  const resolved = resolveTheme(appearance.theme);
  root.dataset.theme = resolved;
  root.dataset.accent = appearance.accent;
  root.dataset.font = appearance.font_family;
  root.dataset.shade =
    resolved === "dark" ? appearance.dark_shade : appearance.light_shade;
  const size = Math.min(18, Math.max(14, Math.round(appearance.editor_font_size)));
  root.style.setProperty("--editor-font-size", `${size}px`);
  root.style.colorScheme = resolved;
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ ...appearance, editor_font_size: size }),
    );
  } catch {
    // Storage may be unavailable; the live appearance still applies.
  }
}

// Apply the last known appearance before the async bootstrap resolves so the
// window does not flash the wrong theme.
const cached = readCache();
if (cached) applyAppearance(cached);
