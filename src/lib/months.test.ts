import { describe, expect, it } from "vitest";
import { monthOptions, nextMonth, previousMonth, resolveActiveMonthView } from "./months";

const NOW = new Date("2026-12-06T08:00:00Z"); // KL: 2026-12-06

describe("resolveActiveMonthView", () => {
  it("defaults to the previous KL month when input is missing or invalid", () => {
    expect(resolveActiveMonthView(undefined, NOW)).toEqual({
      activeMonth: "2026-11",
      requested: false,
      clamped: false,
    });
    expect(resolveActiveMonthView("not-a-month", NOW).activeMonth).toBe("2026-11");
    expect(resolveActiveMonthView(null, NOW).activeMonth).toBe("2026-11");
  });

  it("clamps future months to the current KL month", () => {
    expect(resolveActiveMonthView("2027-05", NOW)).toEqual({
      activeMonth: "2026-12",
      requested: true,
      clamped: true,
    });
  });

  it("accepts valid present or past months as requested", () => {
    expect(resolveActiveMonthView("2026-10", NOW)).toEqual({
      activeMonth: "2026-10",
      requested: true,
      clamped: false,
    });
    expect(resolveActiveMonthView("2026-12", NOW).clamped).toBe(false);
  });
});

describe("previousMonth / nextMonth", () => {
  it("wraps the year boundary", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-12")).toBe("2026-11");
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-01")).toBe("2026-02");
  });
});

describe("monthOptions", () => {
  it("merges data months with previous + current KL months, sorted descending", () => {
    expect(monthOptions(["2026-08", "2026-10"], NOW)).toEqual([
      "2026-12",
      "2026-11",
      "2026-10",
      "2026-08",
    ]);
  });

  it("deduplicates and always includes the current month", () => {
    const options = monthOptions(["2026-12", "2026-11"], NOW);
    expect(options).toEqual(["2026-12", "2026-11"]);
    expect(new Set(options).size).toBe(options.length);
  });
});
