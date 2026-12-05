export const ACCENT_STORAGE_KEY = "maa-accent-color";

export interface AccentPreset {
  id: string;
  label: string;
  light: string;
  dark: string;
  fgLight: string;
  fgDark: string;
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
  {
    id: "blue",
    label: "Blue",
    light: "#2563eb",
    dark: "#60a5fa",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "violet",
    label: "Violet",
    light: "#7c3aed",
    dark: "#a78bfa",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "rose",
    label: "Rose",
    light: "#e11d48",
    dark: "#fb7185",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "orange",
    label: "Orange",
    light: "#ea580c",
    dark: "#fb923c",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "amber",
    label: "Amber",
    light: "#d97706",
    dark: "#fbbf24",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "emerald",
    label: "Emerald",
    light: "#059669",
    dark: "#34d399",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "teal",
    label: "Teal",
    light: "#0d9488",
    dark: "#2dd4bf",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
  {
    id: "slate",
    label: "Slate",
    light: "#334155",
    dark: "#cbd5e1",
    fgLight: "#ffffff",
    fgDark: "#09090b",
  },
] as const;

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_RE.test(value.trim());
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function readableForeground(hex: string): string {
  return relativeLuminance(hex) > 0.36 ? "#09090b" : "#ffffff";
}

/** Lightens dark custom colors slightly so they remain legible on dark canvases. */
function deriveDarkVariant(hex: string): string {
  const lum = relativeLuminance(hex);
  if (lum >= 0.28) return hex;
  const [r, g, b] = parseHexRgb(hex);
  const mix = lum < 0.08 ? 0.45 : 0.28;
  return toHex(r + (255 - r) * mix, g + (255 - g) * mix, b + (255 - b) * mix);
}

export interface ResolvedAccentPalette {
  light: string;
  dark: string;
  fgLight: string;
  fgDark: string;
}

export function resolveAccentPalette(stored: string | null): ResolvedAccentPalette | null {
  if (!stored || stored === "blue") return null;
  const preset = ACCENT_PRESETS.find((p) => p.id === stored);
  if (preset) {
    return {
      light: preset.light,
      dark: preset.dark,
      fgLight: preset.fgLight,
      fgDark: preset.fgDark,
    };
  }
  if (isValidHexColor(stored)) {
    const light = stored.toLowerCase();
    const dark = deriveDarkVariant(light);
    return {
      light,
      dark,
      fgLight: readableForeground(light),
      fgDark: readableForeground(dark),
    };
  }
  return null;
}

export function applyAccentColor(stored: string | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const palette = resolveAccentPalette(stored);
  if (!palette) {
    root.style.removeProperty("--primary-light");
    root.style.removeProperty("--primary-dark");
    root.style.removeProperty("--primary-foreground-light");
    root.style.removeProperty("--primary-foreground-dark");
    return;
  }
  root.style.setProperty("--primary-light", palette.light);
  root.style.setProperty("--primary-dark", palette.dark);
  root.style.setProperty("--primary-foreground-light", palette.fgLight);
  root.style.setProperty("--primary-foreground-dark", palette.fgDark);
}

export function readStoredAccent(): string {
  if (typeof window === "undefined") return "blue";
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (!raw) return "blue";
    if (ACCENT_PRESETS.some((p) => p.id === raw) || isValidHexColor(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return "blue";
}

export function saveAndApplyAccent(value: string): void {
  const normalized = value.trim().toLowerCase();
  const isDefault = normalized === "blue" || normalized === "";
  try {
    if (isDefault) {
      localStorage.removeItem(ACCENT_STORAGE_KEY);
    } else {
      localStorage.setItem(ACCENT_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage errors
  }
  applyAccentColor(isDefault ? null : normalized);
}
