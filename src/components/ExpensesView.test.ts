import { describe, expect, it } from "vitest";
import { mergeOperatingExpenses, resolveExpenseDraftAfterAdd } from "./ExpensesView";

describe("ExpensesView helpers", () => {
  it("merges expenses sharing type and trimmed note", () => {
    const merged = mergeOperatingExpenses([
      { id: 1, month: "2026-06", type: "utilities", amountSen: 12000, note: " TNB ", updatedAt: "2026-06-01" },
      { id: 2, month: "2026-06", type: "utilities", amountSen: 3000, note: "TNB", updatedAt: "2026-06-02" },
      { id: 3, month: "2026-06", type: "rental", amountSen: 80000, note: null, updatedAt: "2026-06-01" },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ type: "utilities", note: "TNB", amountSen: 15000, ids: [1, 2] });
  });

  it("preserves fields edited during an in-flight add", () => {
    expect(resolveExpenseDraftAfterAdd(new Set(["amount"]))).toEqual({
      clearAmount: false,
      clearNote: true,
    });
    expect(resolveExpenseDraftAfterAdd(new Set())).toEqual({
      clearAmount: true,
      clearNote: true,
    });
  });
});
