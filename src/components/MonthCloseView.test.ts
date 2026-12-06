import { describe, expect, it } from "vitest";
import { computeReconciliationGating } from "./MonthCloseView";

describe("MonthCloseView reconciliation gating", () => {
  it("allows balanced close without a note", () => {
    const res = computeReconciliationGating({
      cashInput: "150",
      tngInput: "50",
      expectedNetSen: 20000n,
      closeNote: "",
      hasSheetsInMonth: true,
      confirmEmpty: false,
    });
    expect(res.isBalanced).toBe(true);
    expect(res.canClose).toBe(true);
    expect(res.validationError).toBeNull();
  });

  it("requires variance note when unbalanced and allows close once note is provided", () => {
    const missing = computeReconciliationGating({
      cashInput: "100",
      tngInput: "50",
      expectedNetSen: 20000n,
      closeNote: "   ",
      hasSheetsInMonth: true,
      confirmEmpty: false,
    });
    expect(missing.isBalanced).toBe(false);
    expect(missing.canClose).toBe(false);
    expect(missing.validationError).toBe("varianceNoteRequired");

    const explained = computeReconciliationGating({
      cashInput: "100",
      tngInput: "50",
      expectedNetSen: 20000n,
      closeNote: "bought change coins",
      hasSheetsInMonth: true,
      confirmEmpty: false,
    });
    expect(explained.canClose).toBe(true);
    expect(explained.varianceSen).toBe(-5000n);
  });

  it("requires confirmEmpty when the month has zero sheets", () => {
    const blocked = computeReconciliationGating({
      cashInput: "0",
      tngInput: "0",
      expectedNetSen: 0n,
      closeNote: "",
      hasSheetsInMonth: false,
      confirmEmpty: false,
    });
    expect(blocked.validationError).toBe("emptyMonth");
  });
});
