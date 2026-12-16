import { describe, expect, it } from "vitest";
import { addTotals, periodStart, periodsIn, reportRangeSchema, zeroTotals } from "../src/analytics.js";

describe("report periods", () => {
  it("starts weeks on Monday and months on the 1st", () => {
    expect(periodStart("2025-03-29", "week")).toBe("2025-03-24");
    expect(periodStart("2025-03-30", "week")).toBe("2025-03-24");
    expect(periodStart("2025-03-31", "week")).toBe("2025-03-31");
    expect(periodStart("2025-03-31", "month")).toBe("2025-03-01");
    expect(periodStart("2025-03-31", "day")).toBe("2025-03-31");
  });

  it("lists every period touched by a range once", () => {
    expect(periodsIn("2025-03-29", "2025-04-08", "week")).toEqual(["2025-03-24", "2025-03-31", "2025-04-07"]);
    expect(periodsIn("2024-12-30", "2025-02-01", "month")).toEqual(["2024-12-01", "2025-01-01", "2025-02-01"]);
    expect(periodsIn("2025-01-01", "2025-01-03", "day")).toHaveLength(3);
  });

  it("validates ranges", () => {
    expect(reportRangeSchema.safeParse({ from: "2025-01-02", to: "2025-01-01" }).success).toBe(false);
    expect(reportRangeSchema.safeParse({ from: "2020-01-01", to: "2025-01-01" }).success).toBe(false);
    expect(reportRangeSchema.safeParse({ from: "2025-01-01", to: "2025-12-31" }).success).toBe(true);
  });

  it("adds totals field by field", () => {
    const a = { ...zeroTotals(), net: 5, tax: 1 };
    expect(addTotals(a, a)).toMatchObject({ net: 10, tax: 2, sales: 0 });
  });
});
