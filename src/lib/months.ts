/**
 * Active month resolution: reads clamp a requested month to the current KL
 * month; the previous month is offered as the default review candidate.
 */

import { currentMonthKl, isValidKlMonth } from "./datetime";

export interface MonthView {
  activeMonth: string;
  requested: boolean;
  clamped: boolean;
}

/**
 * Resolve the month a screen should display.
 * - Invalid or missing input -> previous KL month (default review month).
 * - Future months -> clamped to current KL month.
 * - Present/past valid months -> used as requested.
 */
export function resolveActiveMonthView(
  input: string | undefined | null,
  now: Date = new Date(),
): MonthView {
  const current = currentMonthKl(now);
  if (typeof input !== "string" || !isValidKlMonth(input)) {
    return { activeMonth: previousMonth(current), requested: false, clamped: false };
  }
  if (input > current) {
    return { activeMonth: current, requested: true, clamped: true };
  }
  return { activeMonth: input, requested: true, clamped: false };
}

/** Previous month of a YYYY-MM (wraps the year). */
export function previousMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  if (m === 1) return `${year - 1}-12`;
  return `${year}-${String(m - 1).padStart(2, "0")}`;
}

/** Next month of a YYYY-MM (wraps the year). */
export function nextMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  if (m === 12) return `${year + 1}-01`;
  return `${year}-${String(m + 1).padStart(2, "0")}`;
}

/**
 * Ordered unique list of months to offer in a selector: the passed explicit
 * list (e.g. months holding data) merged with the previous and current KL
 * months, sorted descending. Current month is included so operators can log
 * today even before any data exists.
 */
export function monthOptions(
  dataMonths: readonly string[],
  now: Date = new Date(),
): string[] {
  const current = currentMonthKl(now);
  const set = new Set<string>([...dataMonths, previousMonth(current), current]);
  return [...set].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}
