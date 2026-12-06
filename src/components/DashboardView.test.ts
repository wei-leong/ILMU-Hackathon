import { describe, expect, it } from "vitest";
import { buildCostSlices, getDonutSlice } from "./DashboardView";

describe("DashboardView donut math", () => {
  it("filters zero-amount categories and closes slices cleanly at 1.0", () => {
    const slices = buildCostSlices([
      { category: "restock", amountSen: 1000 },
      { category: "gas", amountSen: 0 },
      { category: "transport", amountSen: 1000 },
      { category: "other", amountSen: 1000 },
    ]);
    expect(slices).toHaveLength(3);
    expect(slices[0]!.start).toBe(0);
    expect(slices[2]!.end).toBe(1);
  });

  it("renders a full closed ring path for a single 100% category", () => {
    const { d } = getDonutSlice(60, 60, 52, 30, 0, 1);
    expect(d).toContain("A 52 52 0 1 1");
    expect(d).toContain("A 30 30 0 1 0");
  });
});
