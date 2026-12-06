/** Fixed domain vocabularies shared by UI, API contracts, and DB checks. */

export const COST_CATEGORIES = [
  "restock",
  "gas",
  "transport",
  "wages-daily",
  "maintenance",
  "other",
] as const;

export type CostCategory = (typeof COST_CATEGORIES)[number];

export const OPERATING_EXPENSE_TYPES = ["rental", "utilities", "wages", "other"] as const;

export type OperatingExpenseType = (typeof OPERATING_EXPENSE_TYPES)[number];

export function isCostCategory(value: unknown): value is CostCategory {
  return typeof value === "string" && (COST_CATEGORIES as readonly string[]).includes(value);
}

export function isOperatingExpenseType(value: unknown): value is OperatingExpenseType {
  return (
    typeof value === "string" &&
    (OPERATING_EXPENSE_TYPES as readonly string[]).includes(value)
  );
}

/** Bilingual labels for cost categories: zh first, en second. */
export const COST_CATEGORY_LABELS: Record<CostCategory, { zh: string; en: string }> = {
  restock: { zh: "进货", en: "Restock" },
  gas: { zh: "煤气", en: "Gas" },
  transport: { zh: "交通", en: "Transport" },
  "wages-daily": { zh: "工资", en: "Wages" },
  maintenance: { zh: "维修", en: "Maintenance" },
  other: { zh: "其他", en: "Other" },
};

export const OPERATING_EXPENSE_LABELS: Record<
  OperatingExpenseType,
  { zh: string; en: string }
> = {
  rental: { zh: "租金", en: "Rental" },
  utilities: { zh: "水电", en: "Utilities" },
  wages: { zh: "月薪", en: "Wages" },
  other: { zh: "其他", en: "Other" },
};
