/**
 * Read endpoints: GET /api/cloud-v1/{identity,sheets,dashboard,expenses,close,history,operations/status}
 * All responses are Cache-Control: no-store with X-Content-Type-Options: nosniff.
 * Every SQL INTEGER sum crosses D1 as decimal text and is checked with BigInt math.
 */

import type {
  CloudIdentity,
  MonthTile,
  OperationStatusResponse,
} from "../src/lib/cloud-contract";
import { COST_CATEGORIES, type CostCategory } from "../src/lib/vocab";
import { currentMonthKl, isFutureKlDate, isValidKlDate, todayKl } from "../src/lib/datetime";
import { monthOptions, resolveActiveMonthView } from "../src/lib/months";
import { MoneyRangeError, senToNumber, sumSen } from "../src/lib/money";
import { checkQueryParams } from "../src/lib/parse";
import { jsonError, type WorkerEnv } from "./auth";
import { queryRows, runD1SqlBatch } from "./d1";
import { monthFigures, monthTotalsQuery, parseBigIntText } from "./month-figures";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function jsonOk(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}

function toSen(value: unknown): number {
  return senToNumber(parseBigIntText(value ?? "0"));
}

function toPositiveId(value: unknown): number {
  const num = Number(parseBigIntText(value));
  if (!Number.isSafeInteger(num) || num <= 0) throw new Error("invalidRecord");
  return num;
}

const READ_METHODS = new Set(["GET", "HEAD"]);

export async function handleRead(
  request: Request,
  url: URL,
  env: WorkerEnv,
  identity: CloudIdentity,
): Promise<Response> {
  const path = url.pathname;
  if (!READ_METHODS.has(request.method)) {
    return jsonError("mutationNotSupported");
  }

  try {
    if (path === "/api/cloud-v1/identity") {
      if (!checkQueryParams(url, []).valid) return jsonError("invalidQuery");
      return jsonOk(identity);
    }
    if (path === "/api/cloud-v1/sheets") return await readSheets(url, env);
    if (path === "/api/cloud-v1/dashboard") return await readDashboard(url, env);
    if (path === "/api/cloud-v1/expenses") return await readExpenses(url, env);
    if (path === "/api/cloud-v1/close") return await readClose(url, env, identity);
    if (path === "/api/cloud-v1/history") {
      if (!checkQueryParams(url, []).valid) return jsonError("invalidQuery");
      return await readHistory(env);
    }
    if (path === "/api/cloud-v1/operations/status") {
      return await readOperationStatus(url, env, identity);
    }
    if (path === "/api/cloud-v1/close/reopen") {
      return jsonError("mutationNotSupported");
    }
    return jsonError("notFound");
  } catch (error) {
    if (error instanceof MoneyRangeError || (error instanceof Error && error.message.includes("integer overflow"))) {
      return jsonError("moneyRange");
    }
    if (error instanceof Error && error.message === "invalidRecord") {
      return jsonError("invalidRecord");
    }
    return jsonError("readUnavailable");
  }
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/sheets
// ---------------------------------------------------------------------------

async function readSheets(url: URL, env: WorkerEnv): Promise<Response> {
  const check = checkQueryParams(url, ["date"]);
  if (!check.valid) return jsonError("invalidQuery");
  const today = todayKl();
  const requested = check.params.date;
  const date =
    typeof requested === "string" && isValidKlDate(requested) && !isFutureKlDate(requested)
      ? requested
      : today;

  // Single joined SELECT guarantees coherent sheet + lock state + ordered Cost Lines
  // even when no Daily Sheet exists for `date`.
  const rows = await queryRows(
    env.BOKLI_DB,
    `SELECT
      CAST(s.id AS TEXT) AS id,
      target.date AS date,
      CAST(s.cash_sen AS TEXT) AS cash_sen,
      CAST(s.tng_sen AS TEXT) AS tng_sen,
      s.note AS note,
      s.updated_at AS updated_at,
      CASE WHEN mc.id IS NOT NULL AND (mc.reopened_at IS NULL OR mc.reopened_at = '') THEN 1 ELSE 0 END AS is_closed,
      CAST(l.id AS TEXT) AS line_id,
      l.category AS category,
      CAST(l.amount_sen AS TEXT) AS line_amount,
      l.note AS line_note
    FROM (SELECT ?1 AS date) target
    LEFT JOIN daily_sheets s ON s.date = target.date
    LEFT JOIN month_closes mc ON mc.month = substr(target.date, 1, 7)
    LEFT JOIN cost_lines l ON l.daily_sheet_id = s.id
    ORDER BY l.id`,
    [date],
  );

  const first = rows[0];
  const isClosed = Boolean(first && Number(first.is_closed) === 1);
  if (!first || first.id === null || first.id === undefined) {
    return jsonOk({ date, todayKl: today, isClosed, data: null });
  }

  const cashSen = toSen(first.cash_sen);
  const tngSen = toSen(first.tng_sen);
  const costLines = rows
    .filter((row) => row.line_id !== null && row.line_id !== undefined)
    .map((row) => ({
      id: toPositiveId(row.line_id),
      amountSen: toSen(row.line_amount),
      category: row.category as CostCategory,
      note: (row.line_note as string | null) ?? null,
    }));

  const totalCost = senToNumber(sumSen(costLines.map((line) => BigInt(line.amountSen))));
  const totalRevenue = senToNumber(sumSen([BigInt(cashSen), BigInt(tngSen)]));
  const gross = senToNumber(sumSen([BigInt(totalRevenue), BigInt(-totalCost)]));

  return jsonOk({
    date,
    todayKl: today,
    isClosed,
    data: {
      sheet: {
        id: toPositiveId(first.id),
        date: String(first.date),
        cashSen,
        tngSen,
        note: (first.note as string | null) ?? null,
        updatedAt: String(first.updated_at),
      },
      costLines,
      totalCostSen: totalCost,
      totalRevenueSen: totalRevenue,
      grossProfitSen: gross,
    },
  });
}

// ---------------------------------------------------------------------------
// Shared month summary SQL (one query across all non-future recorded months)
// ---------------------------------------------------------------------------

function allMonthsSummarySql(current: string) {
  return {
    sql: `WITH sheets AS (
        SELECT substr(date, 1, 7) AS month, SUM(cash_sen) AS cash, SUM(tng_sen) AS tng
        FROM daily_sheets WHERE substr(date, 1, 7) <= ?1 GROUP BY substr(date, 1, 7)
      ),
      costs AS (
        SELECT substr(s.date, 1, 7) AS month, SUM(l.amount_sen) AS cost
        FROM cost_lines l JOIN daily_sheets s ON s.id = l.daily_sheet_id
        WHERE substr(s.date, 1, 7) <= ?1 GROUP BY substr(s.date, 1, 7)
      ),
      expenses AS (
        SELECT month, SUM(amount_sen) AS operating
        FROM operating_expenses WHERE month <= ?1 GROUP BY month
      ),
      available AS (
        SELECT month FROM sheets
        UNION SELECT month FROM expenses
        UNION SELECT month FROM month_closes WHERE month <= ?1
      )
      SELECT
        a.month AS month,
        CAST(COALESCE(s.cash, 0) AS TEXT) AS live_cash,
        CAST(COALESCE(s.tng, 0) AS TEXT) AS live_tng,
        CAST(COALESCE(k.cost, 0) AS TEXT) AS live_cost,
        CAST(COALESCE(e.operating, 0) AS TEXT) AS live_operating,
        CAST(mc.id AS TEXT) AS close_id,
        CAST(mc.revenue_sen AS TEXT) AS close_revenue,
        CAST(mc.daily_cost_sen AS TEXT) AS close_cost,
        CAST(mc.gross_sen AS TEXT) AS close_gross,
        CAST(mc.operating_sen AS TEXT) AS close_operating,
        CAST(mc.net_sen AS TEXT) AS close_net,
        CAST(mc.cash_on_hand_sen AS TEXT) AS close_cash_on_hand,
        CAST(mc.tng_on_hand_sen AS TEXT) AS close_tng_on_hand,
        mc.note AS close_note,
        mc.closed_at AS close_closed_at,
        mc.reopened_at AS close_reopened_at,
        mc.reopen_reason AS close_reopen_reason
      FROM available a
      LEFT JOIN sheets s ON s.month = a.month
      LEFT JOIN costs k ON k.month = a.month
      LEFT JOIN expenses e ON e.month = a.month
      LEFT JOIN month_closes mc ON mc.month = a.month
      ORDER BY a.month DESC`,
    params: [current],
  };
}

function buildMonthTiles(rows: Record<string, unknown>[]): {
  tiles: MonthTile[];
  splitsByMonth: Map<string, { cashSen: number; tngSen: number }>;
} {
  const splitsByMonth = new Map<string, { cashSen: number; tngSen: number }>();
  const tiles: MonthTile[] = rows.map((row) => {
    const month = String(row.month);
    const liveCash = parseBigIntText(row.live_cash);
    const liveTng = parseBigIntText(row.live_tng);
    splitsByMonth.set(month, { cashSen: senToNumber(liveCash), tngSen: senToNumber(liveTng) });

    const hasClose = row.close_id !== null && row.close_id !== undefined;
    const reopened = Boolean(row.close_reopened_at);
    if (hasClose && !reopened) {
      const revenueSen = toSen(row.close_revenue);
      const dailyCostSen = toSen(row.close_cost);
      const grossSen = toSen(row.close_gross);
      const operatingSen = toSen(row.close_operating);
      const netSen = toSen(row.close_net);
      const cashOnHand = row.close_cash_on_hand === null || row.close_cash_on_hand === undefined
        ? null
        : parseBigIntText(row.close_cash_on_hand);
      const tngOnHand = row.close_tng_on_hand === null || row.close_tng_on_hand === undefined
        ? null
        : parseBigIntText(row.close_tng_on_hand);
      const balanced =
        cashOnHand !== null && tngOnHand !== null
          ? sumSen([cashOnHand, tngOnHand]) === BigInt(netSen)
          : null;
      return {
        month,
        status: "closed" as const,
        revenueSen,
        dailyCostSen,
        grossSen,
        operatingSen,
        netSen,
        balanced,
      };
    }

    const liveRevenue = sumSen([liveCash, liveTng]);
    const liveCost = parseBigIntText(row.live_cost);
    const liveOperating = parseBigIntText(row.live_operating);
    const gross = sumSen([liveRevenue, -liveCost]);
    const net = sumSen([gross, -liveOperating]);
    return {
      month,
      status: hasClose && reopened ? ("reopened" as const) : ("open" as const),
      revenueSen: senToNumber(liveRevenue),
      dailyCostSen: senToNumber(liveCost),
      grossSen: senToNumber(gross),
      operatingSen: senToNumber(liveOperating),
      netSen: senToNumber(net),
      balanced: null,
    };
  });
  return { tiles, splitsByMonth };
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/dashboard
// ---------------------------------------------------------------------------

async function readDashboard(url: URL, env: WorkerEnv): Promise<Response> {
  const check = checkQueryParams(url, ["month"]);
  if (!check.valid) return jsonError("invalidQuery");
  const current = currentMonthKl();
  const requested = check.params.month;
  const view = resolveActiveMonthView(requested);

  // When no month is requested, prefer the latest recorded non-future month;
  // fallback to current month if empty.
  const activeExpr = requested
    ? view.activeMonth
    : null;

  const targetMonthSubquery = activeExpr
    ? `?1`
    : `COALESCE((SELECT MAX(month) FROM (
        SELECT MAX(substr(date, 1, 7)) AS month FROM daily_sheets WHERE substr(date, 1, 7) <= ?1
        UNION ALL SELECT MAX(month) FROM operating_expenses WHERE month <= ?1
        UNION ALL SELECT MAX(month) FROM month_closes WHERE month <= ?1
      )), ?1)`;

  const batchResults = await runD1SqlBatch(env.BOKLI_DB, [
    allMonthsSummarySql(current),
    {
      sql: `SELECT
          s.date AS date,
          CAST(s.cash_sen + s.tng_sen AS TEXT) AS revenue_sen,
          CAST(COALESCE(SUM(l.amount_sen), 0) AS TEXT) AS cost_sen
        FROM daily_sheets s
        LEFT JOIN cost_lines l ON l.daily_sheet_id = s.id
        WHERE substr(s.date, 1, 7) = (${targetMonthSubquery})
        GROUP BY s.id
        ORDER BY s.date`,
      params: [activeExpr ?? current],
    },
    {
      sql: `SELECT
          l.category AS category,
          CAST(COALESCE(SUM(l.amount_sen), 0) AS TEXT) AS total
        FROM cost_lines l
        JOIN daily_sheets s ON s.id = l.daily_sheet_id
        WHERE substr(s.date, 1, 7) = (${targetMonthSubquery})
        GROUP BY l.category`,
      params: [activeExpr ?? current],
    },
  ]);

  const monthRows = (batchResults[0]?.results ?? []) as Record<string, unknown>[];
  const { tiles, splitsByMonth } = buildMonthTiles(monthRows);
  const activeMonth = activeExpr ?? tiles[0]?.month ?? current;
  const selectedTile = tiles.find((tile) => tile.month === activeMonth);
  const tile: MonthTile = selectedTile ?? {
    month: activeMonth,
    status: "open",
    revenueSen: 0,
    dailyCostSen: 0,
    grossSen: 0,
    operatingSen: 0,
    netSen: 0,
    balanced: null,
  };
  const allTiles = selectedTile ? tiles : [tile, ...tiles].sort((a, b) => (a.month < b.month ? 1 : -1));

  const trendRows = (batchResults[1]?.results ?? []) as Record<string, unknown>[];
  const trend = trendRows.map((row) => ({
    date: String(row.date),
    revenueSen: toSen(row.revenue_sen),
    costSen: toSen(row.cost_sen),
  }));

  const categoryRows = (batchResults[2]?.results ?? []) as Record<string, unknown>[];
  const costByCategory = Object.fromEntries(
    COST_CATEGORIES.map((category) => [category, 0]),
  ) as Record<CostCategory, number>;
  for (const row of categoryRows) {
    const category = String(row.category) as CostCategory;
    if (category in costByCategory) costByCategory[category] = toSen(row.total);
  }

  const split = splitsByMonth.get(activeMonth) ?? { cashSen: 0, tngSen: 0 };
  const totalSen = senToNumber(sumSen([BigInt(split.cashSen), BigInt(split.tngSen)]));

  return jsonOk({
    activeMonth,
    tiles: allTiles,
    tile,
    trend,
    split: { cashSen: split.cashSen, tngSen: split.tngSen, totalSen },
    costByCategory,
  });
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/expenses
// ---------------------------------------------------------------------------

async function readExpenses(url: URL, env: WorkerEnv): Promise<Response> {
  const check = checkQueryParams(url, ["month"]);
  if (!check.valid) return jsonError("invalidQuery");
  const current = currentMonthKl();
  const requested = check.params.month;
  const activeMonth = requested ? resolveActiveMonthView(requested).activeMonth : current;

  const results = await runD1SqlBatch(env.BOKLI_DB, [
    allMonthsSummarySql(current),
    {
      sql: `SELECT CAST(id AS TEXT) AS id, month, type, CAST(amount_sen AS TEXT) AS amount_sen, note, updated_at
        FROM operating_expenses WHERE month = ?1 ORDER BY id`,
      params: [activeMonth],
    },
    monthTotalsQuery(activeMonth),
    {
      sql: `SELECT CASE WHEN EXISTS (
          SELECT 1 FROM month_closes mc WHERE mc.month = ?1 AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
        ) THEN 1 ELSE 0 END AS is_closed`,
      params: [activeMonth],
    },
  ]);

  const monthRows = (results[0]?.results ?? []) as Record<string, unknown>[];
  const dataMonths = monthRows.map((row) => String(row.month));
  const options = monthOptions([...dataMonths, activeMonth]);
  const expenseRows = (results[1]?.results ?? []) as Record<string, unknown>[];
  const figures = monthFigures(results[2]?.results?.[0] as Record<string, unknown> | undefined);
  const isClosed = Number((results[3]?.results?.[0] as Record<string, unknown>)?.is_closed ?? 0) === 1;

  const expenses = expenseRows.map((row) => ({
    id: toPositiveId(row.id),
    month: String(row.month),
    type: String(row.type),
    amountSen: toSen(row.amount_sen),
    note: (row.note as string | null) ?? null,
    updatedAt: String(row.updated_at),
  }));

  return jsonOk({
    activeMonth,
    availableMonths: options,
    monthOptions: options,
    expenses,
    summary: {
      grossSen: figures.grossSen,
      operatingSen: figures.operatingSen,
      netSen: figures.netSen,
    },
    isClosed,
  });
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/close
// ---------------------------------------------------------------------------

async function readClose(
  url: URL,
  env: WorkerEnv,
  identity: CloudIdentity,
): Promise<Response> {
  const check = checkQueryParams(url, ["month"]);
  if (!check.valid) return jsonError("invalidQuery");
  const current = currentMonthKl();
  const view = resolveActiveMonthView(check.params.month);
  const activeMonth = view.activeMonth;

  const results = await runD1SqlBatch(env.BOKLI_DB, [
    allMonthsSummarySql(current),
    monthTotalsQuery(activeMonth),
    {
      sql: `SELECT month,
          CAST(revenue_sen AS TEXT) AS revenue_sen,
          CAST(daily_cost_sen AS TEXT) AS daily_cost_sen,
          CAST(gross_sen AS TEXT) AS gross_sen,
          CAST(operating_sen AS TEXT) AS operating_sen,
          CAST(net_sen AS TEXT) AS net_sen,
          CAST(cash_on_hand_sen AS TEXT) AS cash_on_hand_sen,
          CAST(tng_on_hand_sen AS TEXT) AS tng_on_hand_sen,
          note, closed_at, reopened_at, reopen_reason
        FROM month_closes WHERE month = ?1`,
      params: [activeMonth],
    },
  ]);

  const monthRows = (results[0]?.results ?? []) as Record<string, unknown>[];
  const dataMonths = monthRows.map((row) => String(row.month));
  const options = monthOptions([...dataMonths, activeMonth]);
  const figures = monthFigures(results[1]?.results?.[0] as Record<string, unknown> | undefined);
  const closeRow = results[2]?.results?.[0] as Record<string, unknown> | undefined;

  const closeRecord = closeRow
    ? {
        month: String(closeRow.month),
        revenueSen: toSen(closeRow.revenue_sen),
        dailyCostSen: toSen(closeRow.daily_cost_sen),
        grossSen: toSen(closeRow.gross_sen),
        operatingSen: toSen(closeRow.operating_sen),
        netSen: toSen(closeRow.net_sen),
        cashOnHandSen:
          closeRow.cash_on_hand_sen === null || closeRow.cash_on_hand_sen === undefined
            ? null
            : toSen(closeRow.cash_on_hand_sen),
        tngOnHandSen:
          closeRow.tng_on_hand_sen === null || closeRow.tng_on_hand_sen === undefined
            ? null
            : toSen(closeRow.tng_on_hand_sen),
        note: (closeRow.note as string | null) ?? null,
        closedAt: String(closeRow.closed_at),
        reopenedAt: (closeRow.reopened_at as string | null) ?? null,
        reopenReason: (closeRow.reopen_reason as string | null) ?? null,
      }
    : null;

  return jsonOk({
    activeMonth,
    availableMonths: options,
    monthOptions: options,
    financials: {
      revenueSen: figures.revenueSen,
      dailyCostSen: figures.dailyCostSen,
      grossSen: figures.grossSen,
      operatingSen: figures.operatingSen,
      netSen: figures.netSen,
    },
    closeRecord,
    hasSheetsInMonth: figures.sheetCount > 0,
    userRole: identity.role,
  });
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/history
// ---------------------------------------------------------------------------

async function readHistory(env: WorkerEnv): Promise<Response> {
  const rows = await queryRows(
    env.BOKLI_DB,
    `SELECT month,
      CAST(revenue_sen AS TEXT) AS revenue_sen,
      CAST(daily_cost_sen AS TEXT) AS daily_cost_sen,
      CAST(gross_sen AS TEXT) AS gross_sen,
      CAST(operating_sen AS TEXT) AS operating_sen,
      CAST(net_sen AS TEXT) AS net_sen,
      CAST(cash_on_hand_sen AS TEXT) AS cash_on_hand_sen,
      CAST(tng_on_hand_sen AS TEXT) AS tng_on_hand_sen,
      note, closed_at, reopened_at, reopen_reason
    FROM month_closes ORDER BY month DESC`,
  );

  const items = rows.map((row) => {
    const cashOnHand =
      row.cash_on_hand_sen === null || row.cash_on_hand_sen === undefined
        ? null
        : toSen(row.cash_on_hand_sen);
    const tngOnHand =
      row.tng_on_hand_sen === null || row.tng_on_hand_sen === undefined
        ? null
        : toSen(row.tng_on_hand_sen);
    const netSen = toSen(row.net_sen);
    const actualBig = sumSen([BigInt(cashOnHand ?? 0), BigInt(tngOnHand ?? 0)]);
    const diffBig = sumSen([actualBig, -BigInt(netSen)]);
    return {
      month: String(row.month),
      status: row.reopened_at ? ("reopened" as const) : ("closed" as const),
      revenueSen: toSen(row.revenue_sen),
      dailyCostSen: toSen(row.daily_cost_sen),
      grossSen: toSen(row.gross_sen),
      operatingSen: toSen(row.operating_sen),
      netSen,
      cashOnHandSen: cashOnHand,
      tngOnHandSen: tngOnHand,
      note: (row.note as string | null) ?? null,
      closedAt: String(row.closed_at),
      reopenedAt: (row.reopened_at as string | null) ?? null,
      reopenReason: (row.reopen_reason as string | null) ?? null,
      expectedSen: netSen,
      actualSen: senToNumber(actualBig),
      differenceSen: senToNumber(diffBig),
      balanced: cashOnHand !== null && tngOnHand !== null && diffBig === 0n,
    };
  });
  return jsonOk(items);
}

// ---------------------------------------------------------------------------
// GET /api/cloud-v1/operations/status
// ---------------------------------------------------------------------------

const VALID_OPERATIONS = new Set([
  "sheet.save",
  "sheet.delete",
  "expense.add",
  "expense.delete",
  "month.close",
  "month.reopen",
]);

async function readOperationStatus(
  url: URL,
  env: WorkerEnv,
  identity: CloudIdentity,
): Promise<Response> {
  const operation = url.searchParams.get("operation");
  const operationId = url.searchParams.get("operationId");
  const keys = [...url.searchParams.keys()];
  if (
    keys.some((k) => k !== "operation" && k !== "operationId") ||
    keys.some((k) => url.searchParams.getAll(k).length !== 1) ||
    typeof operation !== "string" ||
    !VALID_OPERATIONS.has(operation) ||
    typeof operationId !== "string" ||
    operationId.length < 1 ||
    operationId.length > 200
  ) {
    return jsonError("invalidQuery");
  }
  if (operation === "month.reopen" && identity.role !== "Admin") {
    return jsonError("forbidden");
  }

  const session = env.BOKLI_DB.withSession("first-primary");
  const row = await session
    .prepare(
      `SELECT payload, result, status, attempt_token
       FROM cloud_operation_receipts
       WHERE actor_user_id = ?1 AND operation = ?2 AND operation_id = ?3`,
    )
    .bind(identity.id, operation, operationId)
    .first<{ payload: string; result: string | null; status: number | null; attempt_token: string }>();

  if (!row || row.result === null) {
    const payload: OperationStatusResponse = { saved: false };
    return jsonOk(payload);
  }

  let parsedResult: unknown;
  try {
    parsedResult = JSON.parse(row.result);
  } catch {
    return jsonError("invalidRecord");
  }

  if (operation === "expense.add" && parsedResult && typeof parsedResult === "object") {
    const body = { ...(parsedResult as Record<string, unknown>), alreadySaved: true };
    const payload: OperationStatusResponse = { saved: true, status: 200, result: body };
    return jsonOk(payload);
  }

  const payload: OperationStatusResponse = {
    saved: true,
    status: row.status ?? 200,
    result: parsedResult,
  };
  return jsonOk(payload);
}
