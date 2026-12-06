/**
 * Asia/Kuala_Lumpur wall-clock helpers. All calendar dates (YYYY-MM-DD) and
 * months (YYYY-MM) are evaluated in UTC+8 — never in the host's local zone.
 */

export const KL_OFFSET_MINUTES = 8 * 60;

/** Current KL wall time components. */
export interface KlNow {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function klNowFrom(date: Date): KlNow {
  const ms = date.getTime() + KL_OFFSET_MINUTES * 60_000;
  const shifted = new Date(ms);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/** Today's KL date as YYYY-MM-DD. */
export function todayKl(now: Date = new Date()): string {
  const parts = klNowFrom(now);
  return formatKlDate(parts.year, parts.month, parts.day);
}

/** Current KL month as YYYY-MM. */
export function currentMonthKl(now: Date = new Date()): string {
  const parts = klNowFrom(now);
  return formatKlMonth(parts.year, parts.month);
}

export function formatKlDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatKlMonth(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

const KL_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const KL_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Strict YYYY-MM-DD validator (shape + real calendar day). */
export function isValidKlDate(value: unknown): value is string {
  if (typeof value !== "string" || !KL_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= lastDay;
}

/** Strict YYYY-MM validator. */
export function isValidKlMonth(value: unknown): value is string {
  return typeof value === "string" && KL_MONTH_PATTERN.test(value);
}

/** True when the date is after today's KL date (rejected on writes). */
export function isFutureKlDate(date: string, now: Date = new Date()): boolean {
  return date > todayKl(now);
}

/** True when the month is after the current KL month (rejected on writes). */
export function isFutureKlMonth(month: string, now: Date = new Date()): boolean {
  return month > currentMonthKl(now);
}

/** Add n days to a YYYY-MM-DD string, returning YYYY-MM-DD. */
export function addKlDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day) + days * 86_400_000;
  const shifted = new Date(ms);
  return formatKlDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

/** Month (YYYY-MM) containing a YYYY-MM-DD date. */
export function monthOfDate(date: string): string {
  return date.slice(0, 7);
}

/** Day-of-month (1..31) from a YYYY-MM-DD string. */
export function dayOfDate(date: string): number {
  return Number(date.slice(8, 10));
}

/** Last day (1..31) of a YYYY-MM month. */
export function daysInMonth(month: string): number {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

/** All YYYY-MM-DD dates within a YYYY-MM month, chronological. */
export function datesInMonth(month: string): string[] {
  const result: string[] = [];
  const last = daysInMonth(month);
  const [year, m] = month.split("-").map(Number);
  for (let day = 1; day <= last; day++) {
    result.push(formatKlDate(year, m, day));
  }
  return result;
}

/**
 * Format a D1 CURRENT_TIMESTAMP (UTC "YYYY-MM-DD HH:MM:SS") as a KL display
 * timestamp "YYYY-MM-DD HH:MM" in Asia/Kuala_Lumpur (UTC+8, no DST).
 */
export function formatKlTimestamp(utcText: string): string {
  const match = utcText.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!match) return utcText;
  const ms = Date.parse(`${match[1]}T${match[2]}Z`);
  if (Number.isNaN(ms)) return utcText;
  const shifted = new Date(ms + KL_OFFSET_MINUTES * 60_000);
  return `${shifted.toISOString().slice(0, 10)} ${shifted.toISOString().slice(11, 16)}`;
}

/** Bilingual month label, e.g. "2026-12" -> "2026年12月" / "Dec 2026". */
export function formatMonthLabel(month: string, lang: "zh" | "en"): string {
  const [year, m] = month.split("-").map(Number);
  if (lang === "zh") return `${year}年${m}月`;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[m - 1]} ${year}`;
}

/** Bilingual weekday + date label for a YYYY-MM-DD, e.g. "周六 12月05日". */
export function formatDateLabel(date: string, lang: "zh" | "en"): string {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (lang === "zh") {
    const names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    return `${names[weekday]} ${month}月${day}日`;
  }
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[weekday]}, ${months[month - 1]} ${day}`;
}
