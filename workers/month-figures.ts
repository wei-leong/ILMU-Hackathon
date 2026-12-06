/**
 * Shared month figures: the exact same monthTotalsQuery() powers the close
 * preview, the close write, and dashboard/expenses reads so numbers always
 * agree. Every SQL INTEGER sum crosses D1 as decimal TEXT for checked BigInt math.
 */

import { MAX_SAFE_SEN, MoneyRangeError, senToNumber, sumSen } from "../src/lib/money";
import type { D1BatchStatementSpec } from "./d1";

export const monthTotalsQuery = (month: string): D1BatchStatementSpec => ({
  sql: `SELECT
    ?1 AS month,
    (SELECT CAST(COALESCE(SUM(cash_sen), 0) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?1) AS cash_sen,
    (SELECT CAST(COALESCE(SUM(tng_sen), 0) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?1) AS tng_sen,
    (SELECT CAST(COALESCE(SUM(cl.amount_sen), 0) AS TEXT) FROM cost_lines cl JOIN daily_sheets ds ON ds.id = cl.daily_sheet_id WHERE substr(ds.date, 1, 7) = ?1) AS daily_cost_sen,
    (SELECT CAST(COALESCE(SUM(amount_sen), 0) AS TEXT) FROM operating_expenses WHERE month = ?1) AS operating_sen,
    (SELECT CAST(COUNT(*) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?1) AS sheet_count`,
  params: [month],
});

export interface RawMonthTotals {
  month: string;
  cash_sen: string;
  tng_sen: string;
  daily_cost_sen: string;
  operating_sen: string;
  sheet_count: string;
}

export interface MonthFigures {
  cashSen: number;
  tngSen: number;
  revenueSen: number;
  dailyCostSen: number;
  grossSen: number;
  operatingSen: number;
  netSen: number;
  sheetCount: number;
}

export function parseBigIntText(value: unknown): bigint {
  const text = String(value ?? "0");
  if (!/^-?\d+$/.test(text)) throw new MoneyRangeError();
  const parsed = BigInt(text);
  if (parsed > MAX_SAFE_SEN || parsed < -MAX_SAFE_SEN) throw new MoneyRangeError();
  return parsed;
}

/** Parse a monthTotalsQuery row with checked BigInt arithmetic. */
export function monthFigures(row: Record<string, unknown> | undefined | null): MonthFigures {
  const cash = parseBigIntText(row?.cash_sen ?? "0");
  const tng = parseBigIntText(row?.tng_sen ?? "0");
  const revenue =
    row?.revenue_sen !== undefined
      ? parseBigIntText(row.revenue_sen)
      : sumSen([cash, tng]);
  const dailyCost = parseBigIntText(row?.daily_cost_sen ?? "0");
  const operating = parseBigIntText(row?.operating_sen ?? "0");
  const gross = sumSen([revenue, -dailyCost]);
  const net = sumSen([gross, -operating]);
  const sheetCount = Number(parseBigIntText(row?.sheet_count ?? "0"));
  return {
    cashSen: senToNumber(cash),
    tngSen: senToNumber(tng),
    revenueSen: senToNumber(revenue),
    dailyCostSen: senToNumber(dailyCost),
    grossSen: senToNumber(gross),
    operatingSen: senToNumber(operating),
    netSen: senToNumber(net),
    sheetCount,
  };
}
