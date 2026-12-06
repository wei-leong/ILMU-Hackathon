import { describe, expect, it } from "vitest";
import {
  COST_CATEGORIES,
  isCostCategory,
  isOperatingExpenseType,
  OPERATING_EXPENSE_TYPES,
} from "./vocab";

describe("COST_CATEGORIES", () => {
  it("contains exactly the six fixed categories", () => {
    expect([...COST_CATEGORIES]).toEqual([
      "restock",
      "gas",
      "transport",
      "wages-daily",
      "maintenance",
      "other",
    ]);
  });
});

describe("OPERATING_EXPENSE_TYPES", () => {
  it("contains exactly the four fixed types", () => {
    expect([...OPERATING_EXPENSE_TYPES]).toEqual(["rental", "utilities", "wages", "other"]);
  });
});

describe("isCostCategory", () => {
  it("accepts known categories", () => {
    expect(isCostCategory("restock")).toBe(true);
    expect(isCostCategory("wages-daily")).toBe(true);
  });

  it("rejects unknown or non-string values", () => {
    expect(isCostCategory("rental")).toBe(false);
    expect(isCostCategory("")).toBe(false);
    expect(isCostCategory(42)).toBe(false);
    expect(isCostCategory(null)).toBe(false);
  });
});

describe("isOperatingExpenseType", () => {
  it("accepts known types", () => {
    expect(isOperatingExpenseType("rental")).toBe(true);
    expect(isOperatingExpenseType("utilities")).toBe(true);
  });

  it("rejects unknown or non-string values", () => {
    expect(isOperatingExpenseType("restock")).toBe(false);
    expect(isOperatingExpenseType(undefined)).toBe(false);
  });
});
