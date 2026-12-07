/**
 * Backend-only YTL ILMU AI parser: POST /api/ai/parse-entry
 *
 * Calls YTL's OpenAI-compatible chat completions endpoint using ILMU_API_KEY
 * from Worker secrets (never exposed to the browser) to extract structured
 * Daily Sheet / Cost Line / Operating Expense drafts from casual Malay,
 * Manglish, English, or Chinese rojak text notes. Strictly read/parse-only —
 * never writes to D1.
 */

import type {
  AiParsedCostLine,
  AiParsedExpense,
  AiParseEntryResponse,
} from "../src/lib/cloud-contract";
import { parseSen, senToNumber, sumSen } from "../src/lib/money";
import { BodyTooLargeError, parseJsonBody } from "../src/lib/parse";
import {
  COST_CATEGORIES,
  isCostCategory,
  isOperatingExpenseType,
  OPERATING_EXPENSE_TYPES,
  type CostCategory,
  type OperatingExpenseType,
} from "../src/lib/vocab";
import { jsonError, type WorkerEnv } from "./auth";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const DEFAULT_BASE_URL = "https://api.ilmu.ai/v1";
const DEFAULT_MODEL = "ilmu-glm-5.3-flash";
const MAX_TEXT_LENGTH = 1000;
const MAX_COST_LINES = 30;
const MAX_EXPENSES = 20;
const UPSTREAM_TIMEOUT_MS = 12_000;

const SYSTEM_PROMPT = `You are a Malaysian hawker / food-stall bookkeeping parser for Bokli.
Parse casual notes written in Malay, Manglish, English, Chinese, or rojak into strict JSON.
Currency is always Malaysian Ringgit (MYR). Return all money amounts as decimal MYR strings (e.g. "45.00", "8.50"), never with "RM" symbols.

Classification rules:
- General sales / "sales pagi 210" / "jual 300" / "cash 200" -> cashMyr (sum multiple cash mentions).
- Touch 'n Go / "tng" / "qr" / "duitnow" / "ewallet" -> tngMyr (sum multiple TnG mentions).
- Daily stall costs -> costLines with category in [${COST_CATEGORIES.join(", ")}]:
  * ingredients, ice, chicken, veggies, drinks, packaging ("beli ayam", "ais", "plastik") -> "restock"
  * cooking gas ("tong gas", "煤气") -> "gas"
  * petrol, delivery, grab, lalamove, parking ("minyak", "tol") -> "transport"
  * daily/part-time helper wages ("upah budak", "日薪") -> "wages-daily"
  * stall repairs / equipment ("baiki kipas", "维修") -> "maintenance"
  * anything else -> "other" (MUST include a concise non-empty note)
- Monthly fixed overheads -> expenses with type in [${OPERATING_EXPENSE_TYPES.join(", ")}]:
  * stall rent ("sewa kedai", "sewa gerai", "租金") -> "rental"
  * electricity/water ("bil api", "bil air", "elektrik", "TNB", "水电") -> "utilities"
  * monthly salaries ("gaji bulan", "薪水") -> "wages"
  * other monthly fixed costs -> "other" (MUST include a concise non-empty note)

Respond with STRICT JSON ONLY matching this exact schema:
{
  "cashMyr": string | null,
  "tngMyr": string | null,
  "costLines": [{ "category": string, "amountMyr": string, "note": string | null }],
  "expenses": [{ "type": string, "amountMyr": string, "note": string | null }],
  "unparsedNotes": string[]
}`;

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1]!.trim() : trimmed;
}

function parseOptionalMyrToSen(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (text === "") return null;
  try {
    const sen = parseSen(text);
    return senToNumber(sen);
  } catch {
    return null;
  }
}

function trimOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, 120);
}

async function callCompletions(
  baseUrl: string,
  apiKey: string,
  model: string,
  context: "daily-sheet" | "expenses",
  text: string,
  includeResponseFormat: boolean,
): Promise<Response> {
  const payload: Record<string, unknown> = {
    model,
    temperature: 0,
    max_tokens: 1024,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `Context: ${context}\nNote: ${text}`,
      },
    ],
  };
  if (includeResponseFormat) {
    payload.response_format = { type: "json_object" };
  }
  return fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

async function discoverFallbackModel(
  baseUrl: string,
  apiKey: string,
  preferredModel: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const payload = (await res.json()) as { data?: Array<{ id?: unknown }> };
    const ids = Array.isArray(payload.data)
      ? payload.data
          .map((entry) => (typeof entry?.id === "string" ? entry.id.trim() : ""))
          .filter((id) => id.length > 0 && !/embed|whisper|tts|audio|moderation/i.test(id))
      : [];
    if (ids.length === 0) return null;

    const lowerPreferred = preferredModel.toLowerCase();
    const exactInsensitive = ids.find((id) => id.toLowerCase() === lowerPreferred);
    if (exactInsensitive && exactInsensitive !== preferredModel) return exactInsensitive;

    const preferredTier = ids.find(
      (id) => id !== preferredModel && /flash|nano|glm|nemo|ilmu/i.test(id),
    );
    if (preferredTier) return preferredTier;

    const firstOther = ids.find((id) => id !== preferredModel);
    return firstOther ?? null;
  } catch {
    return null;
  }
}

async function readUpstreamErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as { error?: { message?: unknown; code?: unknown } | string };
    const detail =
      typeof parsed?.error === "string"
        ? parsed.error
        : typeof parsed?.error?.message === "string"
          ? parsed.error.message
          : "";
    return detail.trim().slice(0, 120);
  } catch {
    return "";
  }
}

export async function handleAiParse(
  request: Request,
  url: URL,
  env: WorkerEnv,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonError("mutationNotSupported");
  }
  if (url.search !== "") {
    return jsonError("aiInvalidInput", "Unexpected query parameters");
  }

  // Same CSRF & Origin guards as /api/cloud-v1/* mutations.
  if (request.headers.get("Origin") !== url.origin) {
    return jsonError("forbidden", "Invalid Origin");
  }
  if (request.headers.get("X-Bokli-Api-Generation") !== "cloud-v1") {
    return jsonError("forbidden", "Missing cloud-v1 generation marker");
  }
  const secFetchSite = request.headers.get("Sec-Fetch-Site");
  if (secFetchSite === "cross-site" || secFetchSite === "none") {
    return jsonError("forbidden", "Cross-site request rejected");
  }

  const contentType = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (contentType !== "application/json") {
    return new Response(
      JSON.stringify({ code: "aiInvalidInput", error: "Content-Type must be application/json" }),
      { status: 415, headers: JSON_HEADERS },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await parseJsonBody(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return new Response(
        JSON.stringify({ code: "aiInvalidInput", error: "Request body exceeds 64 KiB" }),
        { status: 413, headers: JSON_HEADERS },
      );
    }
    return jsonError("aiInvalidInput", "Invalid JSON body");
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return jsonError("aiInvalidInput", "Request body must be a JSON object");
  }
  const record = rawBody as Record<string, unknown>;
  const text = typeof record.text === "string" ? record.text.trim() : "";
  if (text.length < 1 || text.length > MAX_TEXT_LENGTH) {
    return jsonError("aiInvalidInput", `text must be between 1 and ${MAX_TEXT_LENGTH} characters`);
  }
  const context = record.context === "expenses" ? "expenses" : "daily-sheet";

  const apiKey = typeof env.ILMU_API_KEY === "string" ? env.ILMU_API_KEY.trim() : "";
  if (!apiKey) {
    return jsonError("aiNotConfigured", "ILMU AI parser is not configured");
  }

  const baseUrl = (env.ILMU_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  let model = env.ILMU_MODEL?.trim() || DEFAULT_MODEL;

  let upstreamResponse: Response;
  try {
    upstreamResponse = await callCompletions(baseUrl, apiKey, model, context, text, true);

    if (upstreamResponse.status === 404) {
      const discovered = await discoverFallbackModel(baseUrl, apiKey, model);
      if (discovered) {
        await upstreamResponse.body?.cancel();
        model = discovered;
        upstreamResponse = await callCompletions(baseUrl, apiKey, model, context, text, true);
      }
    }

    if (upstreamResponse.status === 400) {
      await upstreamResponse.body?.cancel();
      upstreamResponse = await callCompletions(baseUrl, apiKey, model, context, text, false);
    }
  } catch {
    return jsonError("aiUnavailable", "Could not reach YTL ILMU API");
  }

  if (!upstreamResponse.ok) {
    const detail = await readUpstreamErrorDetail(upstreamResponse);
    const suffix = detail ? `: ${detail}` : "";
    return jsonError("aiUnavailable", `YTL ILMU API responded with HTTP ${upstreamResponse.status}${suffix}`);
  }

  let content: string;
  try {
    const completion = (await upstreamResponse.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    content = completion.choices?.[0]?.message?.content ?? "";
    if (typeof content !== "string" || content.trim() === "") {
      return jsonError("aiParseFailed", "Empty AI response");
    }
  } catch {
    return jsonError("aiUnavailable", "Malformed completion payload from YTL ILMU API");
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(stripMarkdownFences(content));
  } catch {
    return jsonError("aiParseFailed", "AI response was not valid JSON");
  }

  if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
    return jsonError("aiParseFailed", "AI response JSON must be an object");
  }

  const obj = parsedRaw as Record<string, unknown>;
  const cashSen = parseOptionalMyrToSen(obj.cashMyr);
  const tngSen = parseOptionalMyrToSen(obj.tngMyr);

  const costLines: AiParsedCostLine[] = [];
  if (Array.isArray(obj.costLines)) {
    for (const item of obj.costLines.slice(0, MAX_COST_LINES)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const line = item as Record<string, unknown>;
      const amountSen = parseOptionalMyrToSen(line.amountMyr);
      if (amountSen === null || amountSen <= 0) continue;
      let category: CostCategory;
      let note = trimOrNull(line.note);
      if (isCostCategory(line.category)) {
        category = line.category;
      } else {
        category = "other";
        note = note ?? trimOrNull(line.category) ?? "miscellaneous";
      }
      if (category === "other" && !note) {
        note = "miscellaneous";
      }
      costLines.push({ category, amountSen, note });
    }
  }

  const expenses: AiParsedExpense[] = [];
  if (Array.isArray(obj.expenses)) {
    for (const item of obj.expenses.slice(0, MAX_EXPENSES)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const exp = item as Record<string, unknown>;
      const amountSen = parseOptionalMyrToSen(exp.amountMyr);
      if (amountSen === null || amountSen <= 0) continue;
      let type: OperatingExpenseType;
      let note = trimOrNull(exp.note);
      if (isOperatingExpenseType(exp.type)) {
        type = exp.type;
      } else {
        type = "other";
        note = note ?? trimOrNull(exp.type) ?? "miscellaneous";
      }
      if (type === "other" && !note) {
        note = "miscellaneous";
      }
      expenses.push({ type, amountSen, note });
    }
  }

  // Range check totals so downstream sheet/expense math stays safe.
  try {
    sumSen([
      BigInt(cashSen ?? 0),
      BigInt(tngSen ?? 0),
      ...costLines.map((l) => BigInt(l.amountSen)),
      ...expenses.map((e) => BigInt(e.amountSen)),
    ]);
  } catch {
    return jsonError("moneyRange");
  }

  const unparsedNotes = Array.isArray(obj.unparsedNotes)
    ? obj.unparsedNotes
        .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
        .map((entry) => entry.trim().slice(0, 120))
        .slice(0, 10)
    : [];

  if (cashSen === null && tngSen === null && costLines.length === 0 && expenses.length === 0) {
    return jsonError("aiParseFailed", "Could not extract any amounts from note");
  }

  const responsePayload: AiParseEntryResponse = {
    cashSen,
    tngSen,
    costLines,
    expenses,
    unparsedNotes,
    model,
  };

  return new Response(JSON.stringify(responsePayload), {
    status: 200,
    headers: JSON_HEADERS,
  });
}
