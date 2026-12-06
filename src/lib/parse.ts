/** Request-body and query parsing helpers shared by Worker routes. */

export const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KiB

export class BodyTooLargeError extends Error {
  constructor() {
    super("payloadTooLarge");
    this.name = "BodyTooLargeError";
  }
}

export class JsonBodyError extends Error {
  constructor() {
    super("invalidBody");
    this.name = "JsonBodyError";
  }
}

/**
 * Read and JSON.parse a request body enforcing the 64 KiB cap.
 * Throws BodyTooLargeError (413) or JsonBodyError (400).
 */
export async function parseJsonBody(request: Request): Promise<unknown> {
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_JSON_BODY_BYTES) {
    throw new BodyTooLargeError();
  }
  const text = new TextDecoder().decode(raw);
  try {
    return JSON.parse(text);
  } catch {
    throw new JsonBodyError();
  }
}

/** Parse a strictly positive integer id (returns null when invalid). */
export function parsePositiveId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2147483647) {
    return value;
  }
  if (typeof value === "string" && /^\d{1,10}$/.test(value)) {
    const result = Number(value);
    return result > 0 && result <= 2147483647 ? result : null;
  }
  return null;
}

export interface QueryParamCheck {
  valid: boolean;
  params: Record<string, string>;
}

/**
 * Validate query params: max 10 chars per key, no duplicates, no unknown keys
 * beyond the allowed set. Returns parsed params when valid.
 */
export function checkQueryParams(
  url: URL,
  allowed: readonly string[],
): QueryParamCheck {
  const params: Record<string, string> = {};
  for (const key of url.searchParams.keys()) {
    if (key.length > 10 || !allowed.includes(key)) return { valid: false, params: {} };
    const values = url.searchParams.getAll(key);
    if (values.length > 1) return { valid: false, params: {} };
    params[key] = values[0];
  }
  return { valid: true, params };
}
