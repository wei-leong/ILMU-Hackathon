/**
 * Shared wire types, error codes, and mutation contracts for the
 * /api/cloud-v1/* Worker API plus the /api/ai/parse-entry AI contract.
 * Used verbatim by both the Worker (server) and the client libraries.
 */

import type { CostCategory, OperatingExpenseType } from "./vocab";

// ---------------------------------------------------------------------------
// Error codes & payload
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | "invalidConfiguration"
  | "invalidIdentity"
  | "identityUnavailable"
  | "unknownIdentity"
  | "identityChanged"
  | "forbidden"
  | "notFound"
  | "mutationNotSupported"
  | "invalidQuery"
  | "invalidRecord"
  | "readUnavailable"
  | "outcomeUnknown"
  | "maintenance"
  | "saveError"
  | "invalidAmount"
  | "futureDate"
  | "otherNoteRequired"
  | "varianceNoteRequired"
  | "reopenReasonRequired"
  | "monthClosed"
  | "sheetChanged"
  | "closeChanged"
  | "operationConflict"
  | "moneyRange"
  | "aiNotConfigured"
  | "aiUnavailable"
  | "aiParseFailed"
  | "aiInvalidInput";

export const API_ERROR_STATUS: Record<ApiErrorCode, number> = {
  invalidConfiguration: 503,
  invalidIdentity: 401,
  identityUnavailable: 503,
  unknownIdentity: 403,
  identityChanged: 403,
  forbidden: 403,
  notFound: 404,
  mutationNotSupported: 405,
  invalidQuery: 400,
  invalidRecord: 503,
  readUnavailable: 503,
  outcomeUnknown: 503,
  maintenance: 503,
  saveError: 400,
  invalidAmount: 400,
  futureDate: 400,
  otherNoteRequired: 400,
  varianceNoteRequired: 400,
  reopenReasonRequired: 400,
  monthClosed: 409,
  sheetChanged: 409,
  closeChanged: 409,
  operationConflict: 409,
  moneyRange: 422,
  aiNotConfigured: 503,
  aiUnavailable: 503,
  aiParseFailed: 422,
  aiInvalidInput: 400,
};

export interface ApiErrorPayload {
  code: ApiErrorCode;
  error?: string;
}

// ---------------------------------------------------------------------------
// Domain wire records
// ---------------------------------------------------------------------------

export type MonthStatus = "open" | "closed" | "reopened";

export interface CloudIdentity {
  id: number;
  role: "Operator" | "Admin";
  demoMode?: boolean;
}

export interface WireCostLine {
  id: number;
  amountSen: number;
  category: CostCategory;
  note: string | null;
}

export interface WireDailySheet {
  id: number;
  date: string;
  cashSen: number;
  tngSen: number;
  note: string | null;
  updatedAt: string;
}

export interface DailySheetWithCosts {
  sheet: WireDailySheet;
  costLines: WireCostLine[];
  totalCostSen: number;
  totalRevenueSen: number;
  grossProfitSen: number;
}

export interface SheetsResponse {
  date: string;
  todayKl: string;
  isClosed: boolean;
  data: DailySheetWithCosts | null;
}

export interface MonthTile {
  month: string;
  status: MonthStatus;
  revenueSen: number;
  dailyCostSen: number;
  grossSen: number;
  operatingSen: number;
  netSen: number;
  balanced: boolean | null;
}

export interface DashboardTrendPoint {
  date: string;
  revenueSen: number;
  costSen: number;
}

export interface DashboardSplit {
  cashSen: number;
  tngSen: number;
  totalSen: number;
}

export interface DashboardResponse {
  activeMonth: string;
  tiles: MonthTile[];
  tile: MonthTile;
  trend: DashboardTrendPoint[];
  split: DashboardSplit;
  costByCategory: Record<CostCategory, number>;
}

export interface WireOperatingExpense {
  id: number;
  month: string;
  type: OperatingExpenseType;
  amountSen: number;
  note: string | null;
  updatedAt: string;
}

export interface ExpensesSummary {
  grossSen: number;
  operatingSen: number;
  netSen: number;
}

export interface ExpensesResponse {
  activeMonth: string;
  availableMonths: string[];
  monthOptions: string[];
  expenses: WireOperatingExpense[];
  summary: ExpensesSummary;
  isClosed: boolean;
}

export interface MonthFinancials {
  revenueSen: number;
  dailyCostSen: number;
  grossSen: number;
  operatingSen: number;
  netSen: number;
}

export interface WireMonthClose {
  month: string;
  revenueSen: number;
  dailyCostSen: number;
  grossSen: number;
  operatingSen: number;
  netSen: number;
  cashOnHandSen: number | null;
  tngOnHandSen: number | null;
  note: string | null;
  closedAt: string;
  reopenedAt: string | null;
  reopenReason: string | null;
}

export interface CloseResponse {
  activeMonth: string;
  availableMonths: string[];
  monthOptions: string[];
  financials: MonthFinancials;
  closeRecord: WireMonthClose | null;
  hasSheetsInMonth: boolean;
  userRole: "Operator" | "Admin";
}

export interface MonthCloseHistoryItem {
  month: string;
  status: MonthStatus;
  revenueSen: number;
  dailyCostSen: number;
  grossSen: number;
  operatingSen: number;
  netSen: number;
  cashOnHandSen: number | null;
  tngOnHandSen: number | null;
  note: string | null;
  closedAt: string;
  reopenedAt: string | null;
  reopenReason: string | null;
  expectedSen: number;
  actualSen: number;
  differenceSen: number;
  balanced: boolean;
}

export interface OperationStatusResponse {
  saved: boolean;
  status?: number;
  result?: unknown;
}

// ---------------------------------------------------------------------------
// Mutation contracts
// ---------------------------------------------------------------------------

export interface SheetSaveInput {
  date: string;
  cashSen?: number;
  tngSen?: number;
  note?: string | null;
  costLines: { amountSen: number; category: CostCategory; note?: string | null }[];
}

export interface SheetSaveResult extends DailySheetWithCosts {
  sheet: WireDailySheet;
}

export interface SheetDeleteInput {
  date: string;
  id: number;
  updatedAt: string;
}

export interface SheetDeleteResult {
  deleted: boolean;
  date: string;
}

export interface ExpenseAddInput {
  month: string;
  type: OperatingExpenseType;
  amountSen: number;
  note?: string | null;
}

export interface ExpenseAddResult {
  expense: WireOperatingExpense;
  merged: boolean;
  alreadySaved: boolean;
}

export interface ExpenseDeleteInput {
  ids: number[];
}

export interface ExpenseDeleteResult {
  deleted: number;
}

export interface MonthCloseInput {
  month: string;
  cashOnHandSen: number | null;
  tngOnHandSen: number | null;
  note?: string | null;
  confirmEmpty?: boolean;
}

export interface MonthCloseResult {
  close: WireMonthClose;
  balanced: boolean;
  differenceSen: number;
  expectedSen: number;
  actualSen: number;
  warning?: string;
}

export interface MonthReopenInput {
  month: string;
  reason: string;
}

export interface MonthReopenResult {
  close: WireMonthClose;
  message: string;
}

export interface CloudOperationDef {
  operation: CloudOperationName;
  method: "POST" | "DELETE";
  path: string;
}

export type CloudOperationName =
  | "sheet.save"
  | "sheet.delete"
  | "expense.add"
  | "expense.delete"
  | "month.close"
  | "month.reopen";

export const cloudOperations: Record<CloudOperationName, CloudOperationDef> = {
  "sheet.save": { operation: "sheet.save", method: "POST", path: "/api/cloud-v1/sheets" },
  "sheet.delete": { operation: "sheet.delete", method: "DELETE", path: "/api/cloud-v1/sheets" },
  "expense.add": { operation: "expense.add", method: "POST", path: "/api/cloud-v1/expenses" },
  "expense.delete": { operation: "expense.delete", method: "DELETE", path: "/api/cloud-v1/expenses" },
  "month.close": { operation: "month.close", method: "POST", path: "/api/cloud-v1/close" },
  "month.reopen": { operation: "month.reopen", method: "POST", path: "/api/cloud-v1/close/reopen" },
};

export type CloudOperationInput = {
  "sheet.save": SheetSaveInput;
  "sheet.delete": SheetDeleteInput;
  "expense.add": ExpenseAddInput;
  "expense.delete": ExpenseDeleteInput;
  "month.close": MonthCloseInput;
  "month.reopen": MonthReopenInput;
};

export type CloudOperationResult = {
  "sheet.save": SheetSaveResult;
  "sheet.delete": SheetDeleteResult;
  "expense.add": ExpenseAddResult;
  "expense.delete": ExpenseDeleteResult;
  "month.close": MonthCloseResult;
  "month.reopen": MonthReopenResult;
};

/** Human-readable record key used for pending-save replacement. */
export function operationRecordKey(
  operation: CloudOperationName,
  input: CloudOperationInput[CloudOperationName],
): string | null {
  if (operation === "sheet.save" || operation === "sheet.delete") {
    return `sheet ${(input as SheetSaveInput | SheetDeleteInput).date}`;
  }
  if (operation === "month.close" || operation === "month.reopen") {
    return `month ${(input as MonthCloseInput | MonthReopenInput).month}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// AI Quick Note contract (POST /api/ai/parse-entry)
// ---------------------------------------------------------------------------

export interface AiParseEntryRequest {
  text: string;
  context?: "daily-sheet" | "expenses";
  defaultDate?: string;
}

export interface AiParsedCostLine {
  category: CostCategory;
  amountSen: number;
  note: string | null;
}

export interface AiParsedExpense {
  type: OperatingExpenseType;
  amountSen: number;
  note: string | null;
}

export interface AiParseEntryResponse {
  cashSen: number | null;
  tngSen: number | null;
  costLines: AiParsedCostLine[];
  expenses: AiParsedExpense[];
  unparsedNotes: string[];
  model: string;
}
