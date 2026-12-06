/**
 * Cost Line merge rule: duplicate (category, trimmed note) lines collapse into
 * one line with summed sen. The server enforces the same rule via unique
 * partial indexes, so the client consolidates identically before saving.
 */

import { addSen, MAX_SAFE_SEN } from "./money";
import type { CostCategory } from "./vocab";

export interface CostLineLike {
  amountSen: number;
  category: CostCategory;
  note: string | null;
}

export interface GroupedCostLine {
  amountSen: number;
  category: CostCategory;
  note: string | null;
}

/** Normalize a note: null/blank becomes null; otherwise trimmed. */
export function normalizeCostLineNote(note: unknown): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Group cost lines by (category, normalized note) and sum amounts.
 * Throws Error("invalidAmount") when a merged sum overflows the safe range.
 */
export function groupCostLines<T extends CostLineLike>(lines: readonly T[]): GroupedCostLine[] {
  const buckets = new Map<string, { amount: bigint; category: CostCategory; note: string | null }>();
  const order: string[] = [];
  for (const line of lines) {
    const note = normalizeCostLineNote(line.note);
    const key = `${line.category}\u0000${note ?? ""}`;
    const bucket = buckets.get(key);
    if (bucket) {
      try {
        bucket.amount = addSen(bucket.amount, BigInt(line.amountSen));
      } catch (error) {
        if (error instanceof Error && error.message === "moneyRange") {
          throw new Error("invalidAmount");
        }
        throw error;
      }
    } else {
      buckets.set(key, { amount: BigInt(line.amountSen), category: line.category, note });
      order.push(key);
    }
  }
  return order.map((key) => {
    const bucket = buckets.get(key)!;
    if (bucket.amount > MAX_SAFE_SEN) {
      throw new Error("invalidAmount");
    }
    return {
      amountSen: Number(bucket.amount),
      category: bucket.category,
      note: bucket.note,
    };
  });
}
