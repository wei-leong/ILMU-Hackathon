import { describe, expect, it } from "vitest";
import { groupCostLines, normalizeCostLineNote } from "./cost-line-group";

describe("normalizeCostLineNote", () => {
  it("trims and nulls blank notes", () => {
    expect(normalizeCostLineNote("  ayam  ")).toBe("ayam");
    expect(normalizeCostLineNote("   ")).toBeNull();
    expect(normalizeCostLineNote("")).toBeNull();
    expect(normalizeCostLineNote(null)).toBeNull();
    expect(normalizeCostLineNote(undefined)).toBeNull();
    expect(normalizeCostLineNote(123)).toBeNull();
  });
});

describe("groupCostLines", () => {
  it("merges duplicate (category, note) pairs by summing sen", () => {
    const result = groupCostLines([
      { amountSen: 15000, category: "restock", note: "ayam" },
      { amountSen: 500, category: "restock", note: "ayam" },
      { amountSen: 2500, category: "gas", note: null },
    ]);
    expect(result).toEqual([
      { amountSen: 15500, category: "restock", note: "ayam" },
      { amountSen: 2500, category: "gas", note: null },
    ]);
  });

  it("trims notes before grouping so whitespace variants merge", () => {
    const result = groupCostLines([
      { amountSen: 100, category: "other", note: "misc " },
      { amountSen: 200, category: "other", note: " misc" },
    ]);
    expect(result).toEqual([{ amountSen: 300, category: "other", note: "misc" }]);
  });

  it("keeps null-note and same-text-note lines separate", () => {
    const result = groupCostLines([
      { amountSen: 100, category: "gas", note: null },
      { amountSen: 200, category: "gas", note: "tong gas" },
    ]);
    expect(result).toHaveLength(2);
  });

  it("keeps different categories with the same note separate", () => {
    const result = groupCostLines([
      { amountSen: 100, category: "restock", note: "oil" },
      { amountSen: 200, category: "maintenance", note: "oil" },
    ]);
    expect(result).toHaveLength(2);
  });

  it("preserves first-seen order", () => {
    const result = groupCostLines([
      { amountSen: 1, category: "transport", note: "grab" },
      { amountSen: 2, category: "restock", note: null },
      { amountSen: 3, category: "transport", note: "grab" },
    ]);
    expect(result.map((l) => l.category)).toEqual(["transport", "restock"]);
    expect(result[0].amountSen).toBe(4);
  });

  it("throws invalidAmount when a merged sum overflows the safe range", () => {
    expect(() =>
      groupCostLines([
        { amountSen: 9007199254740991, category: "restock", note: "x" },
        { amountSen: 1, category: "restock", note: "x" },
      ]),
    ).toThrow("invalidAmount");
  });

  it("returns an empty array for empty input", () => {
    expect(groupCostLines([])).toEqual([]);
  });
});
