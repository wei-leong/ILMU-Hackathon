import { describe, expect, it } from "vitest";
import {
  consolidateCostLinesForSave,
  createNewCostLine,
  draftReducer,
  findMissingOtherNoteIndex,
  isDraftModified,
  newDraft,
  rebaseCostLinesAfterSave,
} from "./daily-sheet-draft";

describe("daily-sheet-draft", () => {
  it("merges duplicate (category, trimmed note) Cost Lines and flags zero-amount lines", () => {
    const merged = consolidateCostLinesForSave([
      { category: "restock", amountSen: 4500, note: " ayam ", ids: [1] },
      { category: "restock", amountSen: 1500, note: "ayam", ids: [2] },
      { category: "gas", amountSen: 2800, note: null, ids: [3] },
    ]);
    expect(merged.amountErrorIndex).toBeNull();
    expect(merged.lines).toHaveLength(2);
    expect(merged.lines[0]).toMatchObject({ category: "restock", amountSen: 6000, note: "ayam", ids: [1, 2] });

    const withZero = consolidateCostLinesForSave([
      { category: "restock", amountSen: 1000, note: null },
      { category: "gas", amountSen: 0, note: null },
    ]);
    expect(withZero.amountErrorIndex).toBe(1);
  });

  it("flags missing note on 'other' category", () => {
    expect(findMissingOtherNoteIndex([{ category: "other", note: "   " }])).toBe(0);
    expect(findMissingOtherNoteIndex([{ category: "other", note: "ice box" }])).toBe(-1);
  });

  it("preserves mid-flight operator edits during save rebase", () => {
    let draft = newDraft("2026-12-06", { cashInput: "100", tngInput: "50", costLines: [] });
    draft = draftReducer(draft, { type: "saveStarted" });
    draft = draftReducer(draft, { type: "edited", field: "cash", value: "120" });
    draft = draftReducer(draft, {
      type: "saved",
      date: "2026-12-06",
      snapshot: { cashInput: "100", tngInput: "50", costLines: [] },
    });
    expect(draft.cashInput).toBe("120");
    expect(draft.baseline.cashInput).toBe("100");
    expect(isDraftModified(draft)).toBe(true);

    const reverted = draftReducer(draft, { type: "reverted" });
    expect(reverted.cashInput).toBe("100");
    expect(isDraftModified(reverted)).toBe(false);
  });

  it("rebased cost lines retain newly saved IDs for untouched lines while preserving edited lines", () => {
    const local = [
      { category: "restock" as const, amountSen: 4500, note: "ayam" },
      { category: "gas" as const, amountSen: 3000, note: null },
    ];
    const saved = [
      { id: 10, ids: [10], category: "restock" as const, amountSen: 4500, note: "ayam" },
      { id: 11, ids: [11], category: "gas" as const, amountSen: 2800, note: null },
    ];
    const rebased = rebaseCostLinesAfterSave(local, saved, true);
    expect(rebased[0]!.ids).toEqual([10]);
    expect(rebased[1]!.amountSen).toBe(3000);
    expect(rebased[1]!.ids).toBeUndefined();
  });

  it("createNewCostLine removes prior unfilled rows and expands the new row", () => {
    const res = createNewCostLine(
      [
        { category: "restock", amountSen: 1000, note: null },
        { category: "gas", amountSen: 0, note: null },
      ],
      "transport",
    );
    expect(res.lines).toHaveLength(2);
    expect(res.expandedIndex).toBe(1);
    expect(res.lines[1]!.category).toBe("transport");
  });
});
