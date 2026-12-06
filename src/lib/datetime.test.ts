import { describe, expect, it } from "vitest";
import {
  addKlDays,
  currentMonthKl,
  dayOfDate,
  daysInMonth,
  datesInMonth,
  formatDateLabel,
  formatKlTimestamp,
  formatMonthLabel,
  isFutureKlDate,
  isFutureKlMonth,
  isValidKlDate,
  isValidKlMonth,
  monthOfDate,
  todayKl,
} from "./datetime";

describe("todayKl / currentMonthKl", () => {
  it("evaluates UTC+8 regardless of host zone", () => {
    // 2026-12-06T20:30Z is 2026-12-07 04:30 in Kuala Lumpur.
    expect(todayKl(new Date("2026-12-06T20:30:00Z"))).toBe("2026-12-07");
    // 2026-12-06T15:30Z is still 2026-12-06 in Kuala Lumpur (23:30).
    expect(todayKl(new Date("2026-12-06T15:30:00Z"))).toBe("2026-12-06");
    expect(currentMonthKl(new Date("2026-12-06T20:30:00Z"))).toBe("2026-12");
  });

  it("rolls the month at the KL midnight boundary", () => {
    // 2026-06-30T16:00Z is 2026-07-01 00:00 in Kuala Lumpur.
    expect(todayKl(new Date("2026-06-30T16:00:00Z"))).toBe("2026-07-01");
  });
});

describe("isValidKlDate", () => {
  it("accepts real calendar dates", () => {
    expect(isValidKlDate("2026-12-06")).toBe(true);
    expect(isValidKlDate("2024-02-29")).toBe(true);
  });

  it("rejects impossible dates and malformed strings", () => {
    expect(isValidKlDate("2026-13-01")).toBe(false);
    expect(isValidKlDate("2026-02-30")).toBe(false);
    expect(isValidKlDate("2026-2-1")).toBe(false);
    expect(isValidKlDate("20261206")).toBe(false);
    expect(isValidKlDate(20261206)).toBe(false);
    expect(isValidKlDate(null)).toBe(false);
  });
});

describe("isValidKlMonth", () => {
  it("accepts YYYY-MM", () => {
    expect(isValidKlMonth("2026-01")).toBe(true);
    expect(isValidKlMonth("1999-12")).toBe(true);
  });

  it("rejects malformed months", () => {
    expect(isValidKlMonth("2026-00")).toBe(false);
    expect(isValidKlMonth("2026-13")).toBe(false);
    expect(isValidKlMonth("2026-1")).toBe(false);
    expect(isValidKlMonth(202612)).toBe(false);
  });
});

describe("isFutureKlDate / isFutureKlMonth", () => {
  it("detects future dates against KL today", () => {
    const now = new Date("2026-12-06T08:00:00Z");
    expect(isFutureKlDate("2026-12-07", now)).toBe(true);
    expect(isFutureKlDate("2026-12-06", now)).toBe(false);
    expect(isFutureKlDate("2026-12-05", now)).toBe(false);
  });

  it("detects future months against KL current month", () => {
    const now = new Date("2026-12-06T08:00:00Z");
    expect(isFutureKlMonth("2027-01", now)).toBe(true);
    expect(isFutureKlMonth("2026-12", now)).toBe(false);
    expect(isFutureKlMonth("2026-11", now)).toBe(false);
  });
});

describe("addKlDays", () => {
  it("adds and subtracts across month and year boundaries", () => {
    expect(addKlDays("2026-12-06", 1)).toBe("2026-12-07");
    expect(addKlDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addKlDays("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("month helpers", () => {
  it("monthOfDate / dayOfDate", () => {
    expect(monthOfDate("2026-12-06")).toBe("2026-12");
    expect(dayOfDate("2026-12-06")).toBe(6);
  });

  it("daysInMonth handles leap years", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2024-02")).toBe(29);
    expect(daysInMonth("2026-12")).toBe(31);
  });

  it("datesInMonth is chronological and complete", () => {
    const days = datesInMonth("2026-11");
    expect(days).toHaveLength(30);
    expect(days[0]).toBe("2026-11-01");
    expect(days[29]).toBe("2026-11-30");
  });
});

describe("formatKlTimestamp", () => {
  it("converts a UTC D1 timestamp into KL wall time", () => {
    expect(formatKlTimestamp("2026-12-06 15:04:05")).toBe("2026-12-06 23:04");
    expect(formatKlTimestamp("2026-12-31 18:30:00")).toBe("2027-01-01 02:30");
  });

  it("passes through unparseable input unchanged", () => {
    expect(formatKlTimestamp("nonsense")).toBe("nonsense");
  });
});

describe("formatMonthLabel / formatDateLabel", () => {
  it("renders zh first then en", () => {
    expect(formatMonthLabel("2026-12", "zh")).toBe("2026年12月");
    expect(formatMonthLabel("2026-12", "en")).toBe("Dec 2026");
    expect(formatDateLabel("2026-12-05", "zh")).toBe("周六 12月5日");
    expect(formatDateLabel("2026-12-05", "en")).toBe("Sat, Dec 5");
  });
});
