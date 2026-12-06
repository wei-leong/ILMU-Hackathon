import { describe, expect, it } from "vitest";
import {
  addSen,
  computeReconciliation,
  formatMyr,
  MAX_SAFE_SEN,
  parseSen,
  sanitizeMoneyInput,
  sumSen,
  tryParseSen,
} from "./money";

describe("addSen / sumSen", () => {
  it("sums integers exactly", () => {
    expect(addSen(100n, 250n)).toBe(350n);
    expect(sumSen([])).toBe(0n);
    expect(sumSen([1n, 2n, 3n])).toBe(6n);
  });

  it("supports negative results within range", () => {
    expect(addSen(100n, -350n)).toBe(-250n);
  });

  it("throws MoneyRangeError on overflow", () => {
    expect(() => addSen(MAX_SAFE_SEN, 1n)).toThrow("moneyRange");
    expect(() => addSen(-MAX_SAFE_SEN, -1n)).toThrow("moneyRange");
  });
});

describe("parseSen", () => {
  it("parses whole ringgit", () => {
    expect(parseSen("45")).toBe(4500n);
    expect(parseSen("0")).toBe(0n);
  });

  it("parses decimal MYR strings deterministically", () => {
    expect(parseSen("45.00")).toBe(4500n);
    expect(parseSen("8.5")).toBe(850n);
    expect(parseSen("12.05")).toBe(1205n);
    expect(parseSen("0.99")).toBe(99n);
  });

  it("strips RM prefix and commas", () => {
    expect(parseSen("RM 45.00")).toBe(4500n);
    expect(parseSen("1,234.56")).toBe(123456n);
  });

  it("rejects invalid input", () => {
    expect(() => parseSen("abc")).toThrow();
    expect(() => parseSen("")).toThrow();
    expect(() => parseSen("-5")).toThrow();
    expect(() => parseSen("1.234")).toThrow();
    expect(() => parseSen("1.2.3")).toThrow();
  });

  it("rejects amounts beyond the safe range", () => {
    expect(() => parseSen("99999999999999999")).toThrow("moneyRange");
  });
});

describe("tryParseSen", () => {
  it("returns null on invalid input", () => {
    expect(tryParseSen("nope")).toBeNull();
    expect(tryParseSen(null)).toBeNull();
  });

  it("returns sen on valid input", () => {
    expect(tryParseSen("45.00")).toBe(4500n);
  });
});

describe("sanitizeMoneyInput", () => {
  it("strips RM, commas, and stray characters", () => {
    expect(sanitizeMoneyInput("RM 1,234")).toBe("1234");
    expect(sanitizeMoneyInput("rm45")).toBe("45");
    expect(sanitizeMoneyInput("abc")).toBe("");
  });

  it("keeps at most two decimal places", () => {
    expect(sanitizeMoneyInput("45.999")).toBe("45.99");
    expect(sanitizeMoneyInput("45.9")).toBe("45.9");
  });

  it("collapses multiple dots", () => {
    expect(sanitizeMoneyInput("1.2.3")).toBe("1.23");
  });

  it("allows a trailing dot while typing", () => {
    expect(sanitizeMoneyInput("45.")).toBe("45.");
  });
});

describe("formatMyr", () => {
  it("formats sen as RM with two decimals", () => {
    expect(formatMyr(4500n)).toBe("RM45.00");
    expect(formatMyr(850n)).toBe("RM8.50");
    expect(formatMyr(0n)).toBe("RM0.00");
    expect(formatMyr(5n)).toBe("RM0.05");
  });

  it("formats negatives with a leading minus", () => {
    expect(formatMyr(-250n)).toBe("-RM2.50");
  });

  it("accepts numbers", () => {
    expect(formatMyr(12345)).toBe("RM123.45");
  });
});

describe("computeReconciliation", () => {
  it("balances when counted equals net", () => {
    const result = computeReconciliation(400n, 100n, 500n);
    expect(result.balanced).toBe(true);
    expect(result.differenceSen).toBe(0n);
  });

  it("warns on mismatch without blocking", () => {
    const result = computeReconciliation(400n, 80n, 500n);
    expect(result.balanced).toBe(false);
    expect(result.differenceSen).toBe(-20n);
    expect(result.actualSen).toBe(480n);
    expect(result.expectedSen).toBe(500n);
  });
});
