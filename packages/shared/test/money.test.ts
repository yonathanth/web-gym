import { describe, expect, it } from "vitest";
import { formatSantim, percentOf, toSantim } from "../src/money.js";

describe("toSantim", () => {
  it("parses birr strings exactly", () => {
    expect(toSantim("12")).toBe(1200);
    expect(toSantim("12.5")).toBe(1250);
    expect(toSantim("0.07")).toBe(7);
    expect(toSantim("1,250.99")).toBe(125099);
    expect(toSantim("-3.10")).toBe(-310);
  });

  it("rejects malformed amounts", () => {
    expect(() => toSantim("1.234")).toThrow();
    expect(() => toSantim("abc")).toThrow();
    expect(() => toSantim("")).toThrow();
  });
});

describe("formatSantim", () => {
  it("formats with grouping and two decimals", () => {
    expect(formatSantim(125099)).toBe("ETB 1,250.99");
    expect(formatSantim(-5)).toBe("ETB -0.05");
    expect(formatSantim(100, { symbol: false })).toBe("1.00");
  });
});

describe("percentOf", () => {
  it("applies basis points with rounding", () => {
    expect(percentOf(10_000, 1500)).toBe(1500);
    expect(percentOf(333, 1500)).toBe(50);
  });
});
