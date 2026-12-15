import { describe, expect, it } from "vitest";
import { buildThemePalette, contrastRatio, hexColorSchema } from "../src/theme.js";

describe("hexColorSchema", () => {
  it("normalizes hex input", () => {
    expect(hexColorSchema.parse("22C93A")).toBe("#22c93a");
    expect(hexColorSchema.parse(" #ABCDEF ")).toBe("#abcdef");
  });

  it("rejects anything that is not a 6-digit hex", () => {
    expect(hexColorSchema.safeParse("#fff").success).toBe(false);
    expect(hexColorSchema.safeParse("red").success).toBe(false);
    expect(hexColorSchema.safeParse("#22c93a;background:url(x)").success).toBe(false);
  });
});

describe("buildThemePalette", () => {
  it.each(["#22c93a", "#ffeb3b", "#1e3a8a", "#ff5e1f", "#ffffff", "#000000"])("keeps text readable for %s", (hex) => {
    const p = buildThemePalette(hex);
    expect(contrastRatio(p.brand, p.brandText)).toBeGreaterThanOrEqual(4.3);
    expect(contrastRatio(p.brandInk, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("picks dark text on a bright green", () => {
    expect(buildThemePalette("#22c93a").brandText).toBe("#0f1115");
  });
});
