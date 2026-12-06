/**
 * High-level browser API client for Bokli:
 * - Cached identity lookup
 * - No-store page reads
 * - Reload-safe idempotent `save()` backed by localStorage (`bokli.pendingSaves`)
 * - Unconfirmed-save recovery (`checkUnconfirmed()`)
 * - Backend-only AI Quick Note parser (`aiParseEntry()`)
 */

import {
  cloudOperations,
  operationRecordKey,
  type AiParseEntryRequest,
  type AiParseEntryResponse,
  type ApiErrorCode,
  type ApiErrorPayload,
  type CloseResponse,
  type CloudIdentity,
  type CloudOperationInput,
  type CloudOperationName,
  type CloudOperationResult,
  type DashboardResponse,
  type ExpensesResponse,
  type MonthCloseHistoryItem,
  type OperationStatusResponse,
  type SheetsResponse,
} from "./cloud-contract";
import { CLOUD_API_PREFIX, CloudOutcomeUnknownError, sendCloudWrite } from "./cloud-write";

export interface CloudReadsMap {
  identity: CloudIdentity;
  sheets: SheetsResponse;
  dashboard: DashboardResponse;
  expenses: ExpensesResponse;
  close: CloseResponse;
  history: MonthCloseHistoryItem[];
}

const DEMO_ROLE_STORAGE_KEY = "bokli.demoRole";

export type DemoRole = "Operator" | "Admin";

export function getDemoRole(): DemoRole {
  try {
    const stored = window.sessionStorage?.getItem(DEMO_ROLE_STORAGE_KEY);
    return stored === "Admin" ? "Admin" : "Operator";
  } catch {
    return "Operator";
  }
}

export function setDemoRole(role: DemoRole): void {
  try {
    window.sessionStorage?.setItem(DEMO_ROLE_STORAGE_KEY, role);
  } catch {
    // Ignore storage access failures.
  }
  cachedIdentity = null;
}

function demoRoleHeader(): Record<string, string> {
  try {
    const stored = window.sessionStorage?.getItem(DEMO_ROLE_STORAGE_KEY);
    if (stored === "Operator" || stored === "Admin") {
      return { "X-Bokli-Demo-Role": stored };
    }
  } catch {
    // Ignore storage access failures.
  }
  return {};
}

async function getJson<T>(url: string, headers?: HeadersInit): Promise<T> {
  const merged = new Headers(headers);
  const demoHeaders = demoRoleHeader();
  for (const [k, v] of Object.entries(demoHeaders)) {
    if (!merged.has(k)) merged.set(k, v);
  }
  const res = await fetch(url, { headers: merged, cache: "no-store", credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: ApiErrorCode };
  if (!res.ok) {
    throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { code: data.code });
  }
  return data as T;
}

let cachedIdentity: Promise<CloudIdentity> | null = null;

/** Signed-in mapped actor, fetched once per page load. */
export function cloudIdentity(): Promise<CloudIdentity> {
  cachedIdentity ??= getJson<CloudIdentity>(`${CLOUD_API_PREFIX}/identity`).catch((err) => {
    cachedIdentity = null;
    throw err;
  });
  return cachedIdentity;
}

/** Test-only helper to clear cached identity between unit tests. */
export function resetCloudIdentityCache(): void {
  cachedIdentity = null;
}

export function cloudRead<K extends Exclude<keyof CloudReadsMap, "identity">>(
  page: K,
  query = "",
): Promise<CloudReadsMap[K]> {
  return getJson<CloudReadsMap[K]>(`${CLOUD_API_PREFIX}/${page}${query}`);
}

export type SaveOutcome<O extends CloudOperationName> =
  | { saved: true; result: CloudOperationResult[O] }
  | { saved: false; error: ApiErrorPayload };

interface PendingSave {
  operation: CloudOperationName;
  input: string;
  key: string;
  createdAt: number;
  reported?: boolean;
}

const PENDING_SAVES_KEY = "bokli.pendingSaves";
const PENDING_SAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let memoryFallback: PendingSave[] = [];
const settledKeys = new Set<string>();

function parseList(raw: string | null | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isValidPendingSave(value: unknown): value is PendingSave {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PendingSave>;
  if (
    typeof candidate.key !== "string" ||
    candidate.key === "" ||
    typeof candidate.input !== "string" ||
    typeof candidate.createdAt !== "number" ||
    typeof candidate.operation !== "string" ||
    !(candidate.operation in cloudOperations)
  ) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(candidate.input);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function loadPending(now = Date.now()): PendingSave[] {
  let stored: unknown[] = [];
  try {
    stored = parseList(window.localStorage.getItem(PENDING_SAVES_KEY));
  } catch {
    // Missing or blocked storage: fall back to in-memory entries.
  }
  const seen = new Set<string>();
  return [...stored, ...memoryFallback].filter((entry): entry is PendingSave => {
    if (!isValidPendingSave(entry)) return false;
    if (now - entry.createdAt > PENDING_SAVE_MAX_AGE_MS) return false;
    if (settledKeys.has(entry.key) || seen.has(entry.key)) return false;
    seen.add(entry.key);
    return true;
  });
}

function storePending(entries: PendingSave[]): void {
  try {
    if (entries.length > 0) {
      window.localStorage.setItem(PENDING_SAVES_KEY, JSON.stringify(entries));
    } else {
      window.localStorage.removeItem(PENDING_SAVES_KEY);
    }
    memoryFallback = [];
  } catch {
    memoryFallback = entries;
  }
}

function settleKey(key: string): void {
  settledKeys.add(key);
  storePending(loadPending());
}

/** Works on plain http://127.0.0.1 as well as HTTPS (unlike crypto.randomUUID on non-secure origins). */
function generateKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function pendingRecordKey(operation: CloudOperationName, inputJson: string): string | null {
  try {
    return operationRecordKey(operation, JSON.parse(inputJson) as CloudOperationInput[CloudOperationName]);
  } catch {
    return null;
  }
}

async function lookupStatus(
  operation: CloudOperationName,
  key: string,
  actor: string,
): Promise<OperationStatusResponse | null> {
  const origin = typeof location !== "undefined" ? location.origin : "http://127.0.0.1";
  const url = new URL(`${CLOUD_API_PREFIX}/operations/status`, origin);
  url.searchParams.set("operation", operation);
  url.searchParams.set("operationId", key);
  try {
    const answer = await getJson<OperationStatusResponse>(url.href, { "X-Bokli-Actor-Id": actor });
    const result = answer?.saved === true ? answer.result : null;
    const valid =
      answer?.saved === false ||
      (typeof result === "object" && result !== null && !Array.isArray(result));
    return valid ? answer : null;
  } catch {
    return null;
  }
}

const OUTCOME_UNKNOWN: { saved: false; error: ApiErrorPayload } = {
  saved: false,
  error: { code: "outcomeUnknown", error: "Save outcome unknown" },
};

/**
 * Send one durable, reload-safe mutation. Reuses any matching unconfirmed key
 * from localStorage (checking server status first) and never throws.
 */
export async function save<O extends CloudOperationName>(
  operation: O,
  input: CloudOperationInput[O],
): Promise<SaveOutcome<O>> {
  try {
    const actor = String((await cloudIdentity()).id);
    const def = cloudOperations[operation];
    const body = JSON.stringify(input);
    const now = Date.now();
    const entries = loadPending(now);
    const prior = entries.find((e) => e.operation === operation && e.input === body);
    const key = prior?.key ?? generateKey();

    if (prior) {
      const status = await lookupStatus(operation, key, actor);
      if (!status) return OUTCOME_UNKNOWN;
      if (status.saved) {
        settleKey(key);
        return { saved: true, result: status.result as CloudOperationResult[O] };
      }
    } else {
      const replaced = pendingRecordKey(operation, body);
      storePending([
        ...entries.filter((e) => replaced === null || pendingRecordKey(e.operation, e.input) !== replaced),
        { operation, input: body, key, createdAt: now },
      ]);
    }

    const origin = typeof location !== "undefined" ? location.origin : "http://127.0.0.1";
    const url = new URL(def.path, origin);
    const headers: Record<string, string> = {
      "X-Bokli-Actor-Id": actor,
      "Idempotency-Key": key,
      ...demoRoleHeader(),
    };

    let init: RequestInit = {
      method: def.method,
      headers: { ...headers, "Content-Type": "application/json" },
      body,
    };
    if (operation === "sheet.delete") {
      for (const [k, v] of Object.entries(input as unknown as Record<string, unknown>)) {
        url.searchParams.set(k, String(v));
      }
      init = { method: def.method, headers };
    }

    const reply = await sendCloudWrite(new Request(url, init));
    const data = (await reply.json().catch(() => ({}))) as { code?: ApiErrorCode; error?: string };
    settleKey(key);
    return reply.ok
      ? { saved: true, result: data as CloudOperationResult[O] }
      : { saved: false, error: { code: data.code ?? "saveError", error: data.error } };
  } catch (err) {
    if (err instanceof CloudOutcomeUnknownError) return OUTCOME_UNKNOWN;
    const { message, code } = err as { message?: string; code?: ApiErrorCode };
    return { saved: false, error: { code: code ?? "saveError", error: message } };
  }
}

/**
 * Inspect pending unconfirmed operations left over from a reload/tab close.
 * Resolves each once against `/api/cloud-v1/operations/status`.
 */
export async function checkUnconfirmed<O extends CloudOperationName>(
  operation: O,
): Promise<{
  saved: CloudOperationInput[O][];
  notSaved: CloudOperationInput[O][];
  shown: () => void;
}> {
  const empty = { saved: [] as CloudOperationInput[O][], notSaved: [] as CloudOperationInput[O][], shown: () => {} };
  const entries = loadPending().filter((e) => e.operation === operation);
  if (entries.length === 0) return empty;

  const actor = await cloudIdentity().then(
    (id) => String(id.id),
    () => null,
  );
  if (!actor) return empty;

  const answers = await Promise.all(entries.map((e) => lookupStatus(operation, e.key, actor)));
  const saved = entries.filter((_, i) => answers[i]?.saved === true);
  const notSaved = entries.filter((e, i) => answers[i]?.saved === false && !e.reported);

  return {
    saved: saved.map((e) => JSON.parse(e.input) as CloudOperationInput[O]),
    notSaved: notSaved.map((e) => JSON.parse(e.input) as CloudOperationInput[O]),
    shown: () => {
      for (const e of saved) settleKey(e.key);
      const reported = new Set(notSaved.map((e) => e.key));
      if (reported.size > 0) {
        storePending(
          loadPending().map((e) => (reported.has(e.key) ? { ...e, reported: true } : e)),
        );
      }
    },
  };
}

/**
 * Call the backend-only YTL ILMU AI parser (`POST /api/ai/parse-entry`).
 * Strictly parse-only (never mutates D1).
 */
export async function aiParseEntry(
  request: AiParseEntryRequest,
): Promise<{ ok: true; data: AiParseEntryResponse } | { ok: false; error: ApiErrorPayload }> {
  try {
    const actor = String((await cloudIdentity()).id);
    const res = await fetch("/api/ai/parse-entry", {
      method: "POST",
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-Bokli-Api-Generation": "cloud-v1",
        "X-Bokli-Actor-Id": actor,
        ...demoRoleHeader(),
      },
      body: JSON.stringify(request),
    });
    const body = (await res.json().catch(() => ({}))) as {
      code?: ApiErrorCode;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: { code: body.code ?? "aiUnavailable", error: body.error } };
    }
    return { ok: true, data: body as unknown as AiParseEntryResponse };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: "aiUnavailable",
        error: err instanceof Error ? err.message : "Network error",
      },
    };
  }
}
