/**
 * Cloudflare Access authentication: config validation, RS256 Access JWT
 * verification, and D1-backed identity mapping.
 *
 * Only the Cf-Access-Jwt-Assertion header is trusted — never cookies,
 * Authorization headers, or custom email/role headers.
 */

import { API_ERROR_STATUS, type ApiErrorCode, type CloudIdentity } from "../src/lib/cloud-contract";
import type { BokliDb } from "./d1";

export interface WorkerEnv {
  BOKLI_DB: D1Database;
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  ACCESS_ALLOWED_EMAILS: string;
  ACCESS_HEALTH_SERVICE_ID: string;
  APP_VERSION: string;
  HEALTHCHECK_URL?: string;
  ILMU_API_KEY?: string;
  ILMU_API_BASE_URL?: string;
  ILMU_MODEL?: string;
}

export function jsonError(code: ApiErrorCode, error?: string, extraHeaders?: HeadersInit): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(extraHeaders ?? {}),
  });
  return new Response(JSON.stringify(error === undefined ? { code } : { code, error }), {
    status: API_ERROR_STATUS[code],
    headers,
  });
}

const ISSUER_PATTERN = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;
const AUD_PATTERN = /^[!-~]{1,256}$/;
const EMAIL_PATTERN = /^[!-~]+@[!-~]+\.[!-~]+$/;
const SERVICE_ID_PATTERN = /^[A-Za-z0-9_-]+\.access$/;
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;

export type EnvCheck = { ok: true; env: WorkerEnv; allowedEmails: string[] } | { ok: false; response: Response };

export function checkEnv(env: unknown): EnvCheck {
  const raw = env as Partial<WorkerEnv> | undefined;
  const missing: ApiErrorCode = "invalidConfiguration";
  if (!raw) return { ok: false, response: jsonError(missing) };
  if (typeof raw.BOKLI_DB?.prepare !== "function") return { ok: false, response: jsonError(missing) };
  if (typeof raw.ACCESS_ISSUER !== "string" || !ISSUER_PATTERN.test(raw.ACCESS_ISSUER)) {
    return { ok: false, response: jsonError(missing) };
  }
  if (typeof raw.ACCESS_AUD !== "string" || !AUD_PATTERN.test(raw.ACCESS_AUD)) {
    return { ok: false, response: jsonError(missing) };
  }
  if (typeof raw.ACCESS_ALLOWED_EMAILS !== "string" || raw.ACCESS_ALLOWED_EMAILS.trim() === "") {
    return { ok: false, response: jsonError(missing) };
  }
  const emails = raw.ACCESS_ALLOWED_EMAILS.split(",");
  const seen = new Set<string>();
  for (const email of emails) {
    if (
      email.length === 0 ||
      email.length > 254 ||
      email !== email.trim().toLowerCase() ||
      !EMAIL_PATTERN.test(email) ||
      email.split("@").length !== 2 ||
      seen.has(email)
    ) {
      return { ok: false, response: jsonError(missing) };
    }
    seen.add(email);
  }
  if (
    typeof raw.ACCESS_HEALTH_SERVICE_ID !== "string" ||
    !SERVICE_ID_PATTERN.test(raw.ACCESS_HEALTH_SERVICE_ID)
  ) {
    return { ok: false, response: jsonError(missing) };
  }
  if (typeof raw.APP_VERSION !== "string" || !VERSION_PATTERN.test(raw.APP_VERSION)) {
    return { ok: false, response: jsonError(missing) };
  }
  return { ok: true, env: raw as WorkerEnv, allowedEmails: emails };
}

// ---------------------------------------------------------------------------
// JWT verification
// ---------------------------------------------------------------------------

export interface AccessClaims {
  iss: string;
  aud: string | string[];
  type?: string;
  sub: string;
  email?: string;
  common_name?: string;
  exp: number;
  iat: number;
  nbf?: number;
}

interface Jwk {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  d?: string;
  key_ops?: string[];
}

function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new Error("invalid_b64url");
  }
  const normalized = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJsonObject(part: string): Record<string, unknown> {
  const bytes = base64UrlDecode(part);
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_json_object");
  }
  return value as Record<string, unknown>;
}

function importRsaKey(jwk: Jwk): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    { ...jwk, ext: false, key_ops: ["verify"] },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

/** Estimate RSA modulus bit length from base64url "n" (must be >= 2048). */
function modulusBits(jwk: Jwk): number {
  if (!jwk.n) return 0;
  const bytes = base64UrlDecode(jwk.n);
  let firstNonZero = 0;
  while (firstNonZero < bytes.length && bytes[firstNonZero] === 0) firstNonZero++;
  if (firstNonZero >= bytes.length) return 0;
  const leadingZeros = Math.clz32(bytes[firstNonZero]!) - 24;
  return (bytes.length - firstNonZero) * 8 - (leadingZeros < 0 ? 0 : leadingZeros);
}

const JWKS_MAX_BODY = 64 * 1024;

export type VerifyResult =
  | { ok: true; claims: AccessClaims }
  | { ok: false; code: ApiErrorCode };

async function fetchJwks(issuer: string): Promise<Map<string, Jwk>> {
  const response = await fetch(`${issuer}/cdn-cgi/access/certs`, {
    redirect: "manual",
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status !== 200) throw new Error("jwks_http");
  const body = await response.arrayBuffer();
  if (body.byteLength > JWKS_MAX_BODY) throw new Error("jwks_too_large");
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as { keys?: unknown };
  if (!Array.isArray(parsed.keys) || parsed.keys.length === 0 || parsed.keys.length > 20) {
    throw new Error("jwks_malformed");
  }
  const keys = new Map<string, Jwk>();
  for (const rawKey of parsed.keys) {
    if (!rawKey || typeof rawKey !== "object" || Array.isArray(rawKey)) throw new Error("jwks_malformed");
    const key = rawKey as Jwk;
    if (typeof key.kid !== "string" || key.kid === "" || keys.has(key.kid)) {
      throw new Error("jwks_malformed");
    }
    keys.set(key.kid, key);
  }
  return keys;
}

export async function verifyAccess(request: Request, env: WorkerEnv): Promise<VerifyResult> {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (typeof token !== "string" || token === "" || token.length > 16_384) {
    return { ok: false, code: "invalidIdentity" };
  }
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, code: "invalidIdentity" };

  let header: Record<string, unknown>;
  let claimsRaw: Record<string, unknown>;
  try {
    header = decodeJsonObject(parts[0]!);
    claimsRaw = decodeJsonObject(parts[1]!);
  } catch {
    return { ok: false, code: "invalidIdentity" };
  }

  if (
    header.alg !== "RS256" ||
    (header.typ !== undefined && header.typ !== "JWT") ||
    typeof header.kid !== "string" ||
    header.kid === "" ||
    header.crit !== undefined
  ) {
    return { ok: false, code: "invalidIdentity" };
  }

  const now = Math.floor(Date.now() / 1000);
  const claims = claimsRaw as unknown as AccessClaims;
  const aud = claims.aud;
  const audOk =
    aud === env.ACCESS_AUD ||
    (Array.isArray(aud) && aud.every((entry) => typeof entry === "string") && aud.includes(env.ACCESS_AUD));

  if (
    claims.iss !== env.ACCESS_ISSUER ||
    claims.type !== "app" ||
    !audOk ||
    !Number.isSafeInteger(claims.exp) ||
    claims.exp <= now ||
    !Number.isSafeInteger(claims.iat) ||
    claims.iat > now ||
    claims.iat >= claims.exp ||
    (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
    typeof claims.sub !== "string"
  ) {
    return { ok: false, code: "invalidIdentity" };
  }

  let keys: Map<string, Jwk>;
  try {
    keys = await fetchJwks(env.ACCESS_ISSUER);
  } catch {
    return { ok: false, code: "identityUnavailable" };
  }

  const key = keys.get(header.kid);
  if (
    !key ||
    key.kty !== "RSA" ||
    (key.alg !== undefined && key.alg !== "RS256") ||
    (key.use !== undefined && key.use !== "sig") ||
    key.d !== undefined ||
    (key.key_ops !== undefined && !key.key_ops.includes("verify")) ||
    modulusBits(key) < 2048
  ) {
    return { ok: false, code: "invalidIdentity" };
  }

  try {
    const cryptoKey = await importRsaKey(key);
    const signature = base64UrlDecode(parts[2]!);
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, data);
    if (!verified) return { ok: false, code: "invalidIdentity" };
  } catch {
    return { ok: false, code: "invalidIdentity" };
  }

  return { ok: true, claims };
}

// ---------------------------------------------------------------------------
// Identity mapping
// ---------------------------------------------------------------------------

export type IdentityResult =
  | { ok: true; identity: CloudIdentity; email: string }
  | { ok: false; response: Response };

export async function lookupIdentity(
  db: BokliDb,
  claims: AccessClaims,
  allowedEmails: readonly string[],
): Promise<IdentityResult> {
  if (claims.common_name !== undefined) {
    return { ok: false, response: jsonError("forbidden") };
  }
  if (typeof claims.sub !== "string" || claims.sub === "") {
    return { ok: false, response: jsonError("unknownIdentity") };
  }
  if (typeof claims.email !== "string" || [...claims.email].some((ch) => ch.charCodeAt(0) > 127)) {
    return { ok: false, response: jsonError("unknownIdentity") };
  }
  const email = claims.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email) || email.split("@").length !== 2) {
    return { ok: false, response: jsonError("unknownIdentity") };
  }
  if (!allowedEmails.includes(email)) {
    return { ok: false, response: jsonError("unknownIdentity") };
  }
  try {
    const row = await db
      .prepare(
        `SELECT CAST(u.id AS TEXT) AS id, u.role AS role
         FROM user_emails ue JOIN users u ON u.id = ue.user_id
         WHERE ue.email = ?1 LIMIT 1`,
      )
      .bind(email)
      .first<{ id: string; role: string }>();
    const numericId = row ? Number(row.id) : NaN;
    if (!row || !Number.isSafeInteger(numericId) || numericId <= 0 || (row.role !== "Operator" && row.role !== "Admin")) {
      return { ok: false, response: jsonError("unknownIdentity") };
    }
    return { ok: true, identity: { id: numericId, role: row.role }, email };
  } catch {
    return { ok: false, response: jsonError("readUnavailable") };
  }
}

/** Enforce X-Bokli-Actor-Id against the signed identity (403 identityChanged). */
export function checkActorHeader(request: Request, identity: CloudIdentity): Response | null {
  const header = request.headers.get("X-Bokli-Actor-Id");
  if (header === null) return null;
  if (header !== String(identity.id)) return jsonError("identityChanged");
  return null;
}

// ---------------------------------------------------------------------------
// Health route
// ---------------------------------------------------------------------------

export async function handleHealth(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.search !== "" || url.hash !== "" || url.pathname !== "/api/health") {
    return jsonError("mutationNotSupported");
  }
  const verify = await verifyAccess(request, env);
  if (!verify.ok) return jsonError(verify.code);
  const claims = verify.claims;
  const isServiceToken =
    claims.common_name === env.ACCESS_HEALTH_SERVICE_ID &&
    claims.sub === "" &&
    claims.email === undefined;
  if (!isServiceToken) return jsonError("forbidden");
  try {
    await env.BOKLI_DB.prepare("SELECT 1").first();
  } catch {
    return jsonError("readUnavailable");
  }
  return new Response(JSON.stringify({ status: "ok", version: env.APP_VERSION }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
