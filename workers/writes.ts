/**
 * Atomic D1 batch write engine: idempotent mutations with operation receipts,
 * guard-trigger error mapping, and exact-replay semantics.
 *
 * Every mutation executes as ONE native D1 batch on `withSession("first-primary")`:
 * 1. Claim receipt (INSERT ... WHERE NOT EXISTS).
 * 2. Guard maintenance, cross-actor key reuse, and live user/role mapping (only when active).
 * 3. Operation-specific guards & mutations gated by `pending` (this attempt & result IS NULL).
 * 4. Store JSON result + status into `cloud_operation_receipts`.
 * 5. Guard result presence and safe-integer range via `json_tree(r.result)`.
 * 6. Select the receipt row in the same batch and return fresh result, exact replay, or conflict.
 */

import {
  cloudOperations,
  type ApiErrorCode,
  type CloudIdentity,
  type CloudOperationInput,
  type CloudOperationName,
  type CloudOperationResult,
} from "../src/lib/cloud-contract";
import { groupCostLines, type CostLineLike } from "../src/lib/cost-line-group";
import { isFutureKlDate, isFutureKlMonth, isValidKlDate, isValidKlMonth } from "../src/lib/datetime";
import { computeReconciliation, MAX_SAFE_SEN, MoneyRangeError, sumSen } from "../src/lib/money";
import { BodyTooLargeError, parseJsonBody, parsePositiveId } from "../src/lib/parse";
import { isCostCategory, isOperatingExpenseType } from "../src/lib/vocab";
import { jsonError, type WorkerEnv } from "./auth";
import type { D1BatchStatementSpec } from "./d1";
import { monthFigures, monthTotalsQuery, type RawMonthTotals } from "./month-figures";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const MAX_SAFE_INT = Number(MAX_SAFE_SEN);

interface ReceiptRow {
  payload: string;
  result: string | null;
  status: number | null;
  attempt_token: string;
}

const GUARD_CODE_TO_ERROR: Record<string, ApiErrorCode> = {
  BOKLI_MAINTENANCE: "maintenance",
  BOKLI_FORBIDDEN: "forbidden",
  BOKLI_MONEY_RANGE: "moneyRange",
  BOKLI_EXPENSE_OVERFLOW: "invalidAmount",
  BOKLI_NOT_FOUND: "notFound",
  BOKLI_SHEET_CHANGED: "sheetChanged",
  BOKLI_MONTH_LOCKED: "monthClosed",
  BOKLI_ALREADY_OPEN: "saveError",
  BOKLI_STALE_CLOSE: "closeChanged",
  BOKLI_EMPTY_MONTH: "saveError",
  BOKLI_VARIANCE_NOTE: "varianceNoteRequired",
  BOKLI_OPERATION_CONFLICT: "operationConflict",
  BOKLI_RESULT_MISSING: "outcomeUnknown",
};

function mapD1Error(error: unknown): ApiErrorCode | null {
  const message = error instanceof Error ? error.message : String(error);
  const cleaned = message
    .replace(/^D1_ERROR:\s*/, "")
    .replace(/:\s*SQLITE_CONSTRAINT(?:_[A-Z]+)?$/, "")
    .trim();
  if (cleaned in GUARD_CODE_TO_ERROR) return GUARD_CODE_TO_ERROR[cleaned]!;
  for (const [code, apiCode] of Object.entries(GUARD_CODE_TO_ERROR)) {
    if (message.includes(code)) return apiCode;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeNonNegInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_SAFE_INT) {
    return value;
  }
  return null;
}

function normalizeNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function newAttemptToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function jsonResponse(body: string, status: number): Response {
  return new Response(body, { status, headers: JSON_HEADERS });
}

// ---------------------------------------------------------------------------
// HTTP entry: security headers, body/query parsing, dispatch
// ---------------------------------------------------------------------------

export async function handleWrite(
  request: Request,
  url: URL,
  env: WorkerEnv,
  identity: CloudIdentity,
  email: string,
): Promise<Response> {
  if (request.method !== "POST" && request.method !== "DELETE") {
    return jsonError("mutationNotSupported");
  }

  // CSRF & Origin checks.
  if (request.headers.get("Origin") !== url.origin) {
    return jsonError("forbidden", "Invalid mutation Origin");
  }
  if (request.headers.get("X-Bokli-Api-Generation") !== "cloud-v1") {
    return jsonError("forbidden", "Missing cloud-v1 generation marker");
  }
  const secFetchSite = request.headers.get("Sec-Fetch-Site");
  if (secFetchSite === "cross-site" || secFetchSite === "none") {
    return jsonError("forbidden", "Cross-site mutation rejected");
  }

  const opDef = Object.values(cloudOperations).find(
    (def) => def.method === request.method && def.path === url.pathname,
  );
  if (!opDef) return jsonError("mutationNotSupported");
  const operation = opDef.operation;

  const idempotencyKey = request.headers.get("Idempotency-Key");
  if (!idempotencyKey || idempotencyKey.length < 1 || idempotencyKey.length > 200) {
    return jsonError("saveError", "Idempotency-Key header (1..200 chars) is required");
  }

  if (operation === "month.reopen" && identity.role !== "Admin") {
    return jsonError("forbidden", "Admin role required to reopen a closed month");
  }

  try {
    if (operation === "sheet.delete") {
      const keys = [...url.searchParams.keys()];
      if (
        keys.some((k) => k !== "date" && k !== "id" && k !== "updatedAt") ||
        keys.some((k) => url.searchParams.getAll(k).length !== 1)
      ) {
        return jsonError("saveError", "Invalid Daily Sheet delete query");
      }
      const date = url.searchParams.get("date");
      const id = parsePositiveId(url.searchParams.get("id"));
      const updatedAt = url.searchParams.get("updatedAt");
      if (!date || !isValidKlDate(date) || id === null || !updatedAt || updatedAt.length > 100) {
        return jsonError("saveError", "Invalid Daily Sheet delete parameters");
      }
      return await runSheetDelete(env.BOKLI_DB, identity, email, idempotencyKey, { date, id, updatedAt });
    }

    if (url.search !== "") {
      return jsonError("saveError", "Unexpected query parameters");
    }

    const contentType = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (contentType !== "application/json") {
      return new Response(
        JSON.stringify({ code: "saveError", error: "Content-Type must be application/json" }),
        { status: 415, headers: JSON_HEADERS },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await parseJsonBody(request);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return new Response(
          JSON.stringify({ code: "saveError", error: "Request body exceeds 64 KiB" }),
          { status: 413, headers: JSON_HEADERS },
        );
      }
      return jsonError("saveError", "Invalid JSON body");
    }

    const record = asRecord(rawBody);
    if (!record) return jsonError("saveError", "Request body must be a JSON object");

    switch (operation) {
      case "sheet.save":
        return await runSheetSave(env.BOKLI_DB, identity, email, idempotencyKey, record);
      case "expense.add":
        return await runExpenseAdd(env.BOKLI_DB, identity, email, idempotencyKey, record);
      case "expense.delete":
        return await runExpenseDelete(env.BOKLI_DB, identity, email, idempotencyKey, record);
      case "month.close":
        return await runMonthClose(env.BOKLI_DB, identity, email, idempotencyKey, record);
      case "month.reopen":
        return await runMonthReopen(env.BOKLI_DB, identity, email, idempotencyKey, record);
    }
  } catch (error) {
    if (error instanceof MoneyRangeError || (error instanceof Error && error.message.includes("integer overflow"))) {
      return jsonError("moneyRange");
    }
    const mapped = mapD1Error(error);
    if (mapped) return jsonError(mapped);
    return jsonError("outcomeUnknown");
  }
}

// ---------------------------------------------------------------------------
// Atomic D1 batch runner
// ---------------------------------------------------------------------------

interface CommitHelpers {
  pendingSql: string;
  pendingParams: unknown[];
  guard: (conditionSql: string, conditionParams: unknown[], code: string) => D1BatchStatementSpec;
}

interface CommitOutcome {
  body: string;
  status: number;
  replayed: boolean;
}

async function commitBatch(
  binding: D1Database,
  identity: CloudIdentity,
  email: string,
  operation: CloudOperationName,
  operationId: string,
  payload: string,
  buildStatements: (helpers: CommitHelpers) => D1BatchStatementSpec[],
): Promise<CommitOutcome | Response> {
  const attempt = newAttemptToken();
  const activeSql = `EXISTS (
    SELECT 1 FROM cloud_operation_receipts r
    WHERE r.actor_user_id = ? AND r.operation = ? AND r.operation_id = ? AND r.attempt_token = ?
  )`;
  const activeParams = [identity.id, operation, operationId, attempt];

  const pendingSql = `EXISTS (
    SELECT 1 FROM cloud_operation_receipts r
    WHERE r.actor_user_id = ? AND r.operation = ? AND r.operation_id = ? AND r.attempt_token = ? AND r.result IS NULL
  )`;
  const pendingParams = [identity.id, operation, operationId, attempt];

  const guard = (conditionSql: string, conditionParams: unknown[], code: string): D1BatchStatementSpec => ({
    sql: `UPDATE cloud_write_guard SET check_code = CASE WHEN ${conditionSql} THEN ? ELSE NULL END WHERE id = 1 AND ${activeSql}`,
    params: [...conditionParams, code, ...activeParams],
  });

  const statements: D1BatchStatementSpec[] = [
    // 1. Claim receipt slot for (actor, operation, operationId).
    {
      sql: `INSERT INTO cloud_operation_receipts (actor_user_id, operation, operation_id, payload, attempt_token)
        SELECT ?, ?, ?, ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM cloud_operation_receipts
          WHERE actor_user_id = ? AND operation = ? AND operation_id = ?
        )`,
      params: [identity.id, operation, operationId, payload, attempt, identity.id, operation, operationId],
    },
    // 2. Shared guards (only execute if this attempt owns the receipt claim).
    guard(`maintenance <> 0`, [], "BOKLI_MAINTENANCE"),
    guard(
      `EXISTS (SELECT 1 FROM cloud_operation_receipts WHERE operation = ? AND operation_id = ? AND actor_user_id <> ?)`,
      [operation, operationId, identity.id],
      "BOKLI_OPERATION_CONFLICT",
    ),
    guard(
      `NOT EXISTS (
        SELECT 1 FROM users u JOIN user_emails ue ON ue.user_id = u.id
        WHERE u.id = ? AND ue.email = ? AND u.role = ? AND (? <> 'month.reopen' OR u.role = 'Admin')
      )`,
      [identity.id, email, identity.role, operation],
      "BOKLI_FORBIDDEN",
    ),
    // 3. Operation-specific guards, mutations, and receipt result update.
    ...buildStatements({ pendingSql, pendingParams, guard }),
    // 4. Verify receipt result was populated and every numeric value in JSON is a safe integer.
    guard(
      `EXISTS (
        SELECT 1 FROM cloud_operation_receipts r
        WHERE r.actor_user_id = ? AND r.operation = ? AND r.operation_id = ? AND r.result IS NULL
      )`,
      [identity.id, operation, operationId],
      "BOKLI_RESULT_MISSING",
    ),
    guard(
      `EXISTS (
        SELECT 1 FROM cloud_operation_receipts r, json_tree(r.result) j
        WHERE r.actor_user_id = ? AND r.operation = ? AND r.operation_id = ?
          AND j.type IN ('real', 'integer')
          AND (j.atom <> CAST(j.atom AS INTEGER) OR j.atom > ? OR j.atom < ?)
      )`,
      [identity.id, operation, operationId, MAX_SAFE_INT, -MAX_SAFE_INT],
      "BOKLI_MONEY_RANGE",
    ),
    // 5. Read the committed receipt inside the same batch.
    {
      sql: `SELECT payload, result, status, attempt_token
        FROM cloud_operation_receipts
        WHERE actor_user_id = ? AND operation = ? AND operation_id = ?`,
      params: [identity.id, operation, operationId],
    },
  ];

  const session = binding.withSession("first-primary");
  const results = await session.batch(
    statements.map((stmt) => session.prepare(stmt.sql).bind(...(stmt.params ?? []))),
  );

  const receipt = results[results.length - 1]?.results?.[0] as ReceiptRow | undefined;
  if (!receipt) return jsonError("invalidRecord");
  if (receipt.payload !== payload) {
    return jsonError(operation === "expense.add" ? "saveError" : "operationConflict");
  }
  if (receipt.result === null || receipt.status === null) {
    return jsonError("outcomeUnknown");
  }
  return {
    body: receipt.result,
    status: receipt.status,
    replayed: receipt.attempt_token !== attempt,
  };
}

// ---------------------------------------------------------------------------
// Operation 1: sheet.save
// ---------------------------------------------------------------------------

async function runSheetSave(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  record: Record<string, unknown>,
): Promise<Response> {
  const date = record.date;
  if (typeof date !== "string" || !isValidKlDate(date)) {
    return jsonError("saveError", "Invalid date format, expected YYYY-MM-DD");
  }
  if (isFutureKlDate(date)) return jsonError("futureDate", "Date is in the future");

  const cashSen = record.cashSen === undefined ? 0 : safeNonNegInt(record.cashSen);
  const tngSen = record.tngSen === undefined ? 0 : safeNonNegInt(record.tngSen);
  if (cashSen === null || tngSen === null) return jsonError("invalidAmount");

  if (record.note !== undefined && record.note !== null && typeof record.note !== "string") {
    return jsonError("saveError", "Note must be a string");
  }
  const sheetNote = normalizeNote(record.note);

  if (!Array.isArray(record.costLines) || record.costLines.length > 30) {
    return jsonError("saveError", "costLines must be an array of at most 30 Cost Lines");
  }
  const validated: CostLineLike[] = [];
  for (const rawLine of record.costLines) {
    const line = asRecord(rawLine);
    if (!line) return jsonError("saveError", "Each Cost Line must be an object");
    const amountSen = safeNonNegInt(line.amountSen);
    if (amountSen === null || amountSen <= 0) return jsonError("invalidAmount");
    if (!isCostCategory(line.category)) return jsonError("saveError", "Invalid Cost Category");
    if (line.note !== undefined && line.note !== null && typeof line.note !== "string") {
      return jsonError("saveError", "Cost Line note must be a string");
    }
    const lineNote = normalizeNote(line.note);
    if (line.category === "other" && !lineNote) return jsonError("otherNoteRequired");
    validated.push({ amountSen, category: line.category, note: lineNote });
  }

  let grouped: CostLineLike[];
  try {
    grouped = groupCostLines(validated);
  } catch {
    return jsonError("invalidAmount");
  }

  const totalCost = Number(sumSen(grouped.map((l) => BigInt(l.amountSen))));
  sumSen([BigInt(cashSen), BigInt(tngSen), -BigInt(totalCost)]);

  const payload = JSON.stringify({ date, cashSen, tngSen, note: sheetNote, costLines: grouped });
  const nowIso = new Date().toISOString();

  const outcome = await commitBatch(db, identity, email, "sheet.save", key, payload, ({ pendingSql, pendingParams, guard }) => [
    guard(
      `EXISTS (SELECT 1 FROM month_closes mc WHERE mc.month = substr(?, 1, 7) AND (mc.reopened_at IS NULL OR mc.reopened_at = ''))`,
      [date],
      "BOKLI_MONTH_LOCKED",
    ),
    {
      sql: `INSERT INTO daily_sheets (date, cash_sen, tng_sen, note, updated_at)
        SELECT ?, ?, ?, ?, ? WHERE ${pendingSql}
        ON CONFLICT(date) DO UPDATE SET
          cash_sen = excluded.cash_sen,
          tng_sen = excluded.tng_sen,
          note = excluded.note,
          updated_at = max(excluded.updated_at, coalesce(strftime('%Y-%m-%dT%H:%M:%fZ', daily_sheets.updated_at, '+0.001 seconds'), excluded.updated_at))`,
      params: [date, cashSen, tngSen, sheetNote, nowIso, ...pendingParams],
    },
    {
      sql: `DELETE FROM cost_lines WHERE daily_sheet_id = (SELECT id FROM daily_sheets WHERE date = ?) AND ${pendingSql}`,
      params: [date, ...pendingParams],
    },
    ...grouped.map((line) => ({
      sql: `INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note)
        SELECT id, ?, ?, ? FROM daily_sheets WHERE date = ? AND ${pendingSql}`,
      params: [line.amountSen, line.category, line.note, date, ...pendingParams],
    })),
    {
      sql: `UPDATE cloud_operation_receipts
        SET status = 201,
          result = (
            SELECT json_object(
              'sheet', json_object('id', s.id, 'date', s.date, 'cashSen', s.cash_sen, 'tngSen', s.tng_sen, 'note', s.note, 'updatedAt', s.updated_at),
              'costLines', (
                SELECT json_group_array(json_object('id', l.id, 'amountSen', l.amount_sen, 'category', l.category, 'note', l.note))
                FROM (SELECT * FROM cost_lines WHERE daily_sheet_id = s.id ORDER BY id) l
              ),
              'totalCostSen', ?,
              'totalRevenueSen', s.cash_sen + s.tng_sen,
              'grossProfitSen', s.cash_sen + s.tng_sen - ?
            )
            FROM daily_sheets s WHERE s.date = ?
          )
        WHERE actor_user_id = ? AND operation = 'sheet.save' AND operation_id = ? AND ${pendingSql}`,
      params: [totalCost, totalCost, date, identity.id, key, ...pendingParams],
    },
  ]);

  if (outcome instanceof Response) return outcome;
  return jsonResponse(outcome.body, outcome.status);
}

// ---------------------------------------------------------------------------
// Operation 2: sheet.delete
// ---------------------------------------------------------------------------

async function runSheetDelete(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  input: CloudOperationInput["sheet.delete"],
): Promise<Response> {
  const payload = JSON.stringify(input);
  const outcome = await commitBatch(db, identity, email, "sheet.delete", key, payload, ({ pendingSql, pendingParams, guard }) => [
    guard(`NOT EXISTS (SELECT 1 FROM daily_sheets WHERE date = ?)`, [input.date], "BOKLI_NOT_FOUND"),
    guard(
      `EXISTS (SELECT 1 FROM month_closes mc WHERE mc.month = substr(?, 1, 7) AND (mc.reopened_at IS NULL OR mc.reopened_at = ''))`,
      [input.date],
      "BOKLI_MONTH_LOCKED",
    ),
    guard(
      `NOT EXISTS (SELECT 1 FROM daily_sheets WHERE date = ? AND id = ? AND updated_at = ?)`,
      [input.date, input.id, input.updatedAt],
      "BOKLI_SHEET_CHANGED",
    ),
    {
      sql: `DELETE FROM daily_sheets WHERE date = ? AND id = ? AND updated_at = ? AND ${pendingSql}`,
      params: [input.date, input.id, input.updatedAt, ...pendingParams],
    },
    {
      sql: `UPDATE cloud_operation_receipts
        SET status = 200,
          result = json_object('deleted', json('true'), 'date', ?)
        WHERE actor_user_id = ? AND operation = 'sheet.delete' AND operation_id = ? AND ${pendingSql}`,
      params: [input.date, identity.id, key, ...pendingParams],
    },
  ]);

  if (outcome instanceof Response) return outcome;
  return jsonResponse(outcome.body, outcome.status);
}

// ---------------------------------------------------------------------------
// Operation 3: expense.add
// ---------------------------------------------------------------------------

async function runExpenseAdd(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  record: Record<string, unknown>,
): Promise<Response> {
  const month = record.month;
  if (typeof month !== "string" || !isValidKlMonth(month)) {
    return jsonError("saveError", "Invalid month format, expected YYYY-MM");
  }
  if (isFutureKlMonth(month)) return jsonError("futureDate", "Month is in the future");
  if (!isOperatingExpenseType(record.type)) return jsonError("saveError", "Invalid Operating Expense type");
  const expenseType = record.type;
  const amountSen = safeNonNegInt(record.amountSen);
  if (amountSen === null) return jsonError("invalidAmount");
  if (record.note !== undefined && record.note !== null && typeof record.note !== "string") {
    return jsonError("saveError", "Note must be a string");
  }
  const expenseNote = normalizeNote(record.note);
  if (expenseType === "other" && !expenseNote) return jsonError("otherNoteRequired");

  const payload = JSON.stringify({ month, type: expenseType, amountSen, note: expenseNote });
  const nowIso = new Date().toISOString();

  const outcome = await commitBatch(db, identity, email, "expense.add", key, payload, ({ pendingSql, pendingParams, guard }) => [
    guard(
      `EXISTS (SELECT 1 FROM month_closes mc WHERE mc.month = ? AND (mc.reopened_at IS NULL OR mc.reopened_at = ''))`,
      [month],
      "BOKLI_MONTH_LOCKED",
    ),
    guard(
      `EXISTS (SELECT 1 FROM operating_expenses oe WHERE oe.month = ? AND oe.type = ? AND oe.note IS ? AND oe.amount_sen > ? - ?)`,
      [month, expenseType, expenseNote, MAX_SAFE_INT, amountSen],
      "BOKLI_EXPENSE_OVERFLOW",
    ),
    {
      sql: `UPDATE operating_expenses
        SET amount_sen = amount_sen + ?, updated_at = ?
        WHERE month = ? AND type = ? AND note IS ? AND ${pendingSql}`,
      params: [amountSen, nowIso, month, expenseType, expenseNote, ...pendingParams],
    },
    {
      sql: `INSERT INTO operating_expenses (month, type, amount_sen, note, updated_at)
        SELECT ?, ?, ?, ?, ?
        WHERE ${pendingSql}
          AND NOT EXISTS (SELECT 1 FROM operating_expenses WHERE month = ? AND type = ? AND note IS ?)`,
      params: [month, expenseType, amountSen, expenseNote, nowIso, ...pendingParams, month, expenseType, expenseNote],
    },
    {
      sql: `UPDATE cloud_operation_receipts
        SET status = CASE WHEN changes() = 0 THEN 200 ELSE 201 END,
          result = (
            SELECT json_object(
              'expense', json_object('id', oe.id, 'month', oe.month, 'type', oe.type, 'amountSen', oe.amount_sen, 'note', oe.note, 'updatedAt', oe.updated_at),
              'merged', json(CASE WHEN changes() = 0 THEN 'true' ELSE 'false' END),
              'alreadySaved', json('false')
            )
            FROM operating_expenses oe WHERE oe.month = ? AND oe.type = ? AND oe.note IS ?
          )
        WHERE actor_user_id = ? AND operation = 'expense.add' AND operation_id = ? AND ${pendingSql}`,
      params: [month, expenseType, expenseNote, identity.id, key, ...pendingParams],
    },
  ]);

  if (outcome instanceof Response) return outcome;
  if (outcome.replayed) {
    const parsed = JSON.parse(outcome.body) as Record<string, unknown>;
    return jsonResponse(JSON.stringify({ ...parsed, alreadySaved: true }), 200);
  }
  return jsonResponse(outcome.body, outcome.status);
}

// ---------------------------------------------------------------------------
// Operation 4: expense.delete
// ---------------------------------------------------------------------------

async function runExpenseDelete(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  record: Record<string, unknown>,
): Promise<Response> {
  if (!Array.isArray(record.ids) || record.ids.length < 1 || record.ids.length > 50) {
    return jsonError("saveError", "ids must contain 1 to 50 positive IDs");
  }
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const value of record.ids) {
    const parsed = parsePositiveId(value);
    if (parsed === null) return jsonError("saveError", "Invalid expense ID");
    if (!seen.has(parsed)) {
      seen.add(parsed);
      ids.push(parsed);
    }
  }
  ids.sort((a, b) => a - b);

  const placeholders = ids.map(() => "?").join(", ");
  const payload = JSON.stringify({ ids });

  const outcome = await commitBatch(db, identity, email, "expense.delete", key, payload, ({ pendingSql, pendingParams }) => [
    {
      sql: `DELETE FROM operating_expenses WHERE id IN (${placeholders}) AND ${pendingSql}`,
      params: [...ids, ...pendingParams],
    },
    {
      sql: `UPDATE cloud_operation_receipts
        SET status = 200,
          result = json_object('deleted', changes())
        WHERE actor_user_id = ? AND operation = 'expense.delete' AND operation_id = ? AND ${pendingSql}`,
      params: [identity.id, key, ...pendingParams],
    },
  ]);

  if (outcome instanceof Response) return outcome;
  return jsonResponse(outcome.body, outcome.status);
}

// ---------------------------------------------------------------------------
// Operation 5: month.close (up to 3 stale-snapshot attempts)
// ---------------------------------------------------------------------------

async function runMonthClose(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  record: Record<string, unknown>,
): Promise<Response> {
  const month = record.month;
  if (typeof month !== "string" || !isValidKlMonth(month)) {
    return jsonError("saveError", "Invalid month format, expected YYYY-MM");
  }
  if (isFutureKlMonth(month)) return jsonError("futureDate", "Month is in the future");

  const cashOnHandSen = safeNonNegInt(record.cashOnHandSen);
  const tngOnHandSen = safeNonNegInt(record.tngOnHandSen);
  if (cashOnHandSen === null || tngOnHandSen === null) return jsonError("invalidAmount");

  if (record.note !== undefined && record.note !== null && typeof record.note !== "string") {
    return jsonError("saveError", "Note must be a string");
  }
  const closeNote = normalizeNote(record.note);
  const confirmEmpty = record.confirmEmpty === true;
  const payload = JSON.stringify({ month, cashOnHandSen, tngOnHandSen, note: closeNote, confirmEmpty });

  // Fast-path exact replay before recomputing live totals.
  const session = db.withSession("first-primary");
  const existing = await session
    .prepare(
      `SELECT payload, result, status, attempt_token FROM cloud_operation_receipts
       WHERE actor_user_id = ?1 AND operation = 'month.close' AND operation_id = ?2`,
    )
    .bind(identity.id, key)
    .first<ReceiptRow>();
  if (existing) {
    if (existing.payload !== payload) return jsonError("operationConflict");
    if (existing.result === null || existing.status === null) return jsonError("outcomeUnknown");
    return jsonResponse(existing.result, existing.status);
  }

  for (let retry = 0; retry < 3; retry++) {
    const totalsSpec = monthTotalsQuery(month);
    const snapshot = await session
      .prepare(totalsSpec.sql)
      .bind(...(totalsSpec.params ?? []))
      .first<RawMonthTotals>();
    if (!snapshot) return jsonError("readUnavailable");

    const figures = monthFigures(snapshot as unknown as Record<string, unknown>);
    const rec = computeReconciliation(BigInt(cashOnHandSen), BigInt(tngOnHandSen), BigInt(figures.netSen));
    const warning = rec.balanced
      ? null
      : `Reconciliation mismatch: expected ${rec.expectedSen} sen, actual ${rec.actualSen} sen (difference: ${rec.differenceSen} sen)`;
    const closedAt = new Date().toISOString();

    try {
      const outcome = await commitBatch(db, identity, email, "month.close", key, payload, ({ pendingSql, pendingParams, guard }) => [
        guard(
          `EXISTS (SELECT 1 FROM month_closes mc WHERE mc.month = ? AND (mc.reopened_at IS NULL OR mc.reopened_at = ''))`,
          [month],
          "BOKLI_MONTH_LOCKED",
        ),
        guard(
          `EXISTS (
            SELECT 1 FROM (
              SELECT
                (SELECT CAST(COALESCE(SUM(cash_sen), 0) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?) AS cash_sen,
                (SELECT CAST(COALESCE(SUM(tng_sen), 0) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?) AS tng_sen,
                (SELECT CAST(COALESCE(SUM(cl.amount_sen), 0) AS TEXT) FROM cost_lines cl JOIN daily_sheets ds ON ds.id = cl.daily_sheet_id WHERE substr(ds.date, 1, 7) = ?) AS daily_cost_sen,
                (SELECT CAST(COALESCE(SUM(amount_sen), 0) AS TEXT) FROM operating_expenses WHERE month = ?) AS operating_sen,
                (SELECT CAST(COUNT(*) AS TEXT) FROM daily_sheets WHERE substr(date, 1, 7) = ?) AS sheet_count
            ) live
            WHERE live.cash_sen <> ? OR live.tng_sen <> ? OR live.daily_cost_sen <> ? OR live.operating_sen <> ? OR live.sheet_count <> ?
          )`,
          [
            month,
            month,
            month,
            month,
            month,
            snapshot.cash_sen,
            snapshot.tng_sen,
            snapshot.daily_cost_sen,
            snapshot.operating_sen,
            snapshot.sheet_count,
          ],
          "BOKLI_STALE_CLOSE",
        ),
        guard(`? = '0' AND ? = 0`, [snapshot.sheet_count, confirmEmpty ? 1 : 0], "BOKLI_EMPTY_MONTH"),
        guard(`? = 0 AND ? IS NULL`, [rec.balanced ? 1 : 0, closeNote], "BOKLI_VARIANCE_NOTE"),
        {
          sql: `UPDATE month_closes
            SET revenue_sen = ?, daily_cost_sen = ?, gross_sen = ?, operating_sen = ?, net_sen = ?,
              cash_on_hand_sen = ?, tng_on_hand_sen = ?, note = ?, closed_at = ?, reopened_at = NULL, reopen_reason = NULL
            WHERE month = ? AND ${pendingSql}`,
          params: [
            figures.revenueSen,
            figures.dailyCostSen,
            figures.grossSen,
            figures.operatingSen,
            figures.netSen,
            cashOnHandSen,
            tngOnHandSen,
            closeNote,
            closedAt,
            month,
            ...pendingParams,
          ],
        },
        {
          sql: `INSERT INTO month_closes (month, revenue_sen, daily_cost_sen, gross_sen, operating_sen, net_sen, cash_on_hand_sen, tng_on_hand_sen, note, closed_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE ${pendingSql} AND NOT EXISTS (SELECT 1 FROM month_closes WHERE month = ?)`,
          params: [
            month,
            figures.revenueSen,
            figures.dailyCostSen,
            figures.grossSen,
            figures.operatingSen,
            figures.netSen,
            cashOnHandSen,
            tngOnHandSen,
            closeNote,
            closedAt,
            ...pendingParams,
            month,
          ],
        },
        {
          sql: `INSERT INTO month_close_events (month, action, at, reason, snapshot, actor_user_id, actor_role)
            SELECT c.month, 'close', c.closed_at, c.note,
              json_object('id', c.id, 'month', c.month, 'revenueSen', c.revenue_sen, 'dailyCostSen', c.daily_cost_sen, 'grossSen', c.gross_sen,
                'operatingSen', c.operating_sen, 'netSen', c.net_sen, 'cashOnHandSen', c.cash_on_hand_sen, 'tngOnHandSen', c.tng_on_hand_sen,
                'note', c.note, 'closedAt', c.closed_at, 'reopenedAt', c.reopened_at, 'reopenReason', c.reopen_reason),
              ?, ?
            FROM month_closes c WHERE c.month = ? AND ${pendingSql}`,
          params: [identity.id, identity.role, month, ...pendingParams],
        },
        {
          sql: `UPDATE cloud_operation_receipts
            SET status = 201,
              result = (
                SELECT json_patch(
                  json_object(
                    'close', json_object('month', c.month, 'revenueSen', c.revenue_sen, 'dailyCostSen', c.daily_cost_sen, 'grossSen', c.gross_sen,
                      'operatingSen', c.operating_sen, 'netSen', c.net_sen, 'cashOnHandSen', c.cash_on_hand_sen, 'tngOnHandSen', c.tng_on_hand_sen,
                      'note', c.note, 'closedAt', c.closed_at, 'reopenedAt', c.reopened_at, 'reopenReason', c.reopen_reason),
                    'balanced', json(?),
                    'differenceSen', ?,
                    'expectedSen', ?,
                    'actualSen', ?
                  ),
                  CASE WHEN ? IS NULL THEN '{}' ELSE json_object('warning', ?) END
                )
                FROM month_closes c WHERE c.month = ?
              )
            WHERE actor_user_id = ? AND operation = 'month.close' AND operation_id = ? AND ${pendingSql}`,
          params: [
            rec.balanced ? "true" : "false",
            Number(rec.differenceSen),
            Number(rec.expectedSen),
            Number(rec.actualSen),
            warning,
            warning,
            month,
            identity.id,
            key,
            ...pendingParams,
          ],
        },
      ]);

      if (outcome instanceof Response) return outcome;
      return jsonResponse(outcome.body, outcome.status);
    } catch (error) {
      if (mapD1Error(error) !== "closeChanged") throw error;
    }
  }

  return jsonError("closeChanged", "Month changed during close; review its current totals");
}

// ---------------------------------------------------------------------------
// Operation 6: month.reopen (Admin only)
// ---------------------------------------------------------------------------

async function runMonthReopen(
  db: D1Database,
  identity: CloudIdentity,
  email: string,
  key: string,
  record: Record<string, unknown>,
): Promise<Response> {
  const month = record.month;
  if (typeof month !== "string" || !isValidKlMonth(month)) {
    return jsonError("saveError", "Invalid month format, expected YYYY-MM");
  }
  if (typeof record.reason !== "string") return jsonError("reopenReasonRequired");
  const reason = normalizeNote(record.reason);
  if (!reason) return jsonError("reopenReasonRequired");

  const payload = JSON.stringify({ month, reason });
  const reopenedAt = new Date().toISOString();

  const outcome = await commitBatch(db, identity, email, "month.reopen", key, payload, ({ pendingSql, pendingParams, guard }) => [
    guard(`NOT EXISTS (SELECT 1 FROM month_closes WHERE month = ?)`, [month], "BOKLI_NOT_FOUND"),
    guard(
      `EXISTS (SELECT 1 FROM month_closes WHERE month = ? AND reopened_at IS NOT NULL AND reopened_at <> '')`,
      [month],
      "BOKLI_ALREADY_OPEN",
    ),
    {
      sql: `UPDATE month_closes SET reopened_at = ?, reopen_reason = ? WHERE month = ? AND ${pendingSql}`,
      params: [reopenedAt, reason, month, ...pendingParams],
    },
    {
      sql: `INSERT INTO month_close_events (month, action, at, reason, snapshot, actor_user_id, actor_role)
        SELECT c.month, 'reopen', c.reopened_at, c.reopen_reason,
          json_object('id', c.id, 'month', c.month, 'revenueSen', c.revenue_sen, 'dailyCostSen', c.daily_cost_sen, 'grossSen', c.gross_sen,
            'operatingSen', c.operating_sen, 'netSen', c.net_sen, 'cashOnHandSen', c.cash_on_hand_sen, 'tngOnHandSen', c.tng_on_hand_sen,
            'note', c.note, 'closedAt', c.closed_at, 'reopenedAt', c.reopened_at, 'reopenReason', c.reopen_reason),
          ?, ?
        FROM month_closes c WHERE c.month = ? AND ${pendingSql}`,
      params: [identity.id, identity.role, month, ...pendingParams],
    },
    {
      sql: `UPDATE cloud_operation_receipts
        SET status = 200,
          result = (
            SELECT json_object(
              'close', json_object('month', c.month, 'revenueSen', c.revenue_sen, 'dailyCostSen', c.daily_cost_sen, 'grossSen', c.gross_sen,
                'operatingSen', c.operating_sen, 'netSen', c.net_sen, 'cashOnHandSen', c.cash_on_hand_sen, 'tngOnHandSen', c.tng_on_hand_sen,
                'note', c.note, 'closedAt', c.closed_at, 'reopenedAt', c.reopened_at, 'reopenReason', c.reopen_reason),
              'message', ?
            )
            FROM month_closes c WHERE c.month = ?
          )
        WHERE actor_user_id = ? AND operation = 'month.reopen' AND operation_id = ? AND ${pendingSql}`,
      params: [`Month "${month}" successfully reopened`, month, identity.id, key, ...pendingParams],
    },
  ]);

  if (outcome instanceof Response) return outcome;
  return jsonResponse(outcome.body, outcome.status);
}

export { cloudOperations };
export type { CloudOperationName, CloudOperationInput, CloudOperationResult };
