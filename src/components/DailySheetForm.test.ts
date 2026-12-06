import { describe, expect, it } from "vitest";
import { applyAiParsedToDraft } from "./DailySheetForm";

describe("DailySheetForm AI draft merge", () => {
  it("adds AI-parsed cash, TnG, and cost lines onto existing draft figures and merges identical categories", () => {
    const result = applyAiParsedToDraft(
      {
        cashInput: "100",
        tngInput: "",
        costLines: [{ category: "restock", amountSen: 2000, note: "ayam", ids: [1] }],
      },
      {
        cashSen: 21000,
        tngSen: 8500,
        costLines: [
          { category: "restock", amountSen: 4500, note: "ayam" },
          { category: "restock", amountSen: 800, note: "ais" },
        ],
        expenses: [],
        unparsedNotes: [],
        model: "ILMU-GLM-5.3-Flash",
      },
    );

    expect(result.cashInput).toBe("310");
    expect(result.tngInput).toBe("85");
    expect(result.costLines).toHaveLength(2);
    expect(result.costLines[0]).toMatchObject({ category: "restock", note: "ayam", amountSen: 6500 });
    expect(result.costLines[1]).toMatchObject({ category: "restock", note: "ais", amountSen: 800 });
  });
});
