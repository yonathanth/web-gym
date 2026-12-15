import { describe, expect, it } from "vitest";
import { addMonths, businessToday, daysBetween, periodEnd } from "../src/dates.js";

describe("business dates", () => {
  it("uses Addis Ababa time for today", () => {
    expect(businessToday(new Date("2026-12-15T21:30:00Z"))).toBe("2026-12-16");
    expect(businessToday(new Date("2026-12-15T20:59:00Z"))).toBe("2026-12-15");
  });

  it("clamps month ends", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });

  it("computes inclusive period ends", () => {
    expect(periodEnd("2026-12-15", 1, "month")).toBe("2027-01-14");
    expect(periodEnd("2026-12-15", 1, "day")).toBe("2026-12-15");
    expect(periodEnd("2026-12-15", 2, "week")).toBe("2026-12-28");
    expect(periodEnd("2026-12-15", 1, "year")).toBe("2027-12-14");
    expect(daysBetween("2026-12-15", "2027-01-14")).toBe(30);
  });
});
