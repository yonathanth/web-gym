import { z } from "zod";

export const DEFAULT_THEME_COLOR = "#22c93a";
export const INK = "#0f1115";
const WHITE = "#ffffff";

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#?[0-9a-fA-F]{6}$/, "Use a 6-digit hex color like #22c93a")
  .transform((value) => `#${value.replace("#", "").toLowerCase()}`);

export type ThemePalette = {
  brand: string;
  brandStrong: string;
  brandInk: string;
  brandSoft: string;
  brandBorder: string;
  brandText: string;
};

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

function mix(hex: string, target: string, amount: number): string {
  const a = toRgb(hex);
  const b = toRgb(target);
  return toHex([0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * amount) as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function darkenUntil(hex: string, against: string, ratio: number): string {
  for (let step = 0; step <= 20; step++) {
    const candidate = mix(hex, INK, step * 0.05);
    if (contrastRatio(candidate, against) >= ratio) return candidate;
  }
  return INK;
}

export function buildThemePalette(input: string): ThemePalette {
  const brand = hexColorSchema.parse(input);
  return {
    brand,
    brandStrong: mix(brand, INK, 0.15),
    brandInk: darkenUntil(brand, WHITE, 4.5),
    brandSoft: mix(brand, WHITE, 0.9),
    brandBorder: mix(brand, WHITE, 0.65),
    brandText: contrastRatio(brand, WHITE) >= contrastRatio(brand, INK) ? WHITE : INK,
  };
}

export function paletteToCssVars(palette: ThemePalette): Record<string, string> {
  return {
    "--brand": palette.brand,
    "--brand-strong": palette.brandStrong,
    "--brand-ink": palette.brandInk,
    "--brand-soft": palette.brandSoft,
    "--brand-border": palette.brandBorder,
    "--brand-text": palette.brandText,
  };
}
