/**
 * Integer-sen money math for MYR (1 RM = 100 sen).
 *
 * All amounts are stored, transmitted, and computed as integer sen.
 * Arithmetic uses BigInt with range checks so every result stays within
 * ±Number.MAX_SAFE_INTEGER before being converted back to JSON numbers.
 */

export const MAX_SAFE_SEN = 9007199254740991n; // Number.MAX_SAFE_INTEGER

export class MoneyRangeError extends Error {
  constructor() {
    super("moneyRange");
    this.name = "MoneyRangeError";
  }
}

/** Add sen values with safe-integer range enforcement. */
export function addSen(...values: bigint[]): bigint {
  let total = 0n;
  for (const value of values) {
    total += value;
  }
  if (total > MAX_SAFE_SEN || total < -MAX_SAFE_SEN) {
    throw new MoneyRangeError();
  }
  return total;
}

/** Sum an array of sen BigInts; empty array sums to 0n. Throws on overflow. */
export function sumSen(values: readonly bigint[]): bigint {
  return addSen(...values);
}

/** Coerce a checked BigInt into a JSON-safe number (must already be in range). */
export function senToNumber(value: bigint): number {
  if (value > MAX_SAFE_SEN || value < -MAX_SAFE_SEN) {
    throw new MoneyRangeError();
  }
  return Number(value);
}

/** Parse a positive integer (already in sen) into a safe BigInt. */
export function parseSenInteger(value: unknown): bigint {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    throw new Error("invalidAmount");
  }
  const result = BigInt(text);
  if (result > MAX_SAFE_SEN) {
    throw new MoneyRangeError();
  }
  return result;
}

/**
 * Parse a user/LLM-supplied decimal MYR string (e.g. "45.00", "8.5", "RM 12")
 * into integer sen. Never uses floating-point multiplication.
 * Accepts at most 2 decimal places (extra places are rejected, not rounded).
 */
export function parseSen(input: unknown): bigint {
  const text = String(input ?? "")
    .trim()
    .replace(/^rm\s*/i, "")
    .replace(/,/g, "");
  const match = text.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) {
    throw new Error("invalidAmount");
  }
  const wholePart = BigInt(match[1]);
  const fraction = match[2] ?? "";
  const fractionSen = BigInt(fraction.padEnd(2, "0") || "0");
  const result = wholePart * 100n + fractionSen;
  if (result > MAX_SAFE_SEN) {
    throw new MoneyRangeError();
  }
  return result;
}

/** Like parseSen but returns null instead of throwing on invalid input. */
export function tryParseSen(input: unknown): bigint | null {
  try {
    return parseSen(input);
  } catch {
    return null;
  }
}

/**
 * Sanitize a raw keyboard string into a display-safe decimal MYR string.
 * Strips "RM", commas, and spaces; keeps digits with at most 2 decimal places.
 * Returns "" for input that has no valid prefix.
 */
export function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (cleaned === "") return "";
  const parts = cleaned.split(".");
  if (parts.length === 1) return parts[0];
  const wholePart = parts[0];
  const fraction = parts.slice(1).join("");
  if (wholePart === "" && fraction === "") return "";
  if (fraction === "") return `${wholePart}.`;
  return `${wholePart || "0"}.${fraction.slice(0, 2)}`;
}

/** Format integer sen as an RM display string, e.g. 4500n -> "RM45.00". */
export function formatMyr(sen: bigint | number): string {
  const value = typeof sen === "bigint" ? sen : BigInt(Math.trunc(sen));
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const wholePart = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}RM${wholePart.toString()}.${fraction}`;
}

export interface Reconciliation {
  expectedSen: bigint;
  actualSen: bigint;
  differenceSen: bigint;
  balanced: boolean;
}

/** Compare counted cash + TnG against expected net profit sen. Warn-only. */
export function computeReconciliation(
  cashOnHandSen: bigint,
  tngOnHandSen: bigint,
  netSen: bigint,
): Reconciliation {
  const actualSen = addSen(cashOnHandSen, tngOnHandSen);
  const differenceSen = actualSen - netSen;
  return { expectedSen: netSen, actualSen, differenceSen, balanced: differenceSen === 0n };
}
