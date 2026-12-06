/**
 * Test JWT helpers: generates a fresh RSA keypair, signs Cloudflare-Access-style
 * app JWTs and service tokens, and exposes the JWKS as JSON. Runs inside
 * workerd via vitest-pool-workers.
 */

export const TEST_ISSUER = "https://bokli-test.cloudflareaccess.com";
export const TEST_AUD = "bokli-test";
export const OPERATOR_EMAIL = "mom@example.invalid";
export const ADMIN_EMAIL = "admin@example.invalid";
export const HEALTH_SERVICE_ID = "bokli-test.access";

export interface TestKeys {
  privateKeyPem: string;
  jwksJson: string;
  kid: string;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeJson(value: unknown): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
}

function pemToBytes(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function generateTestKeys(): Promise<TestKeys> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const kid = base64UrlEncode(crypto.getRandomValues(new Uint8Array(8)));
  const privateKeyPem = await crypto.subtle
    .exportKey("pkcs8", pair.privateKey)
    .then((buffer) => {
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const b64 = btoa(binary).replace(/(.{64})/g, "$1\n");
      return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`;
    });
  const jwksJson = JSON.stringify({
    keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }],
  });
  return { privateKeyPem, jwksJson, kid };
}

export interface TestJwtOptions {
  email?: string;
  commonName?: string;
  sub?: string;
  type?: string;
  expShiftSeconds?: number;
  iatShiftSeconds?: number;
  nbf?: number;
  aud?: string | string[];
  issuer?: string;
  typHeader?: string;
  crit?: unknown;
  algHeader?: string;
}

export async function signTestJwt(keys: TestKeys, options: TestJwtOptions = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header: Record<string, unknown> = {
    alg: options.algHeader ?? "RS256",
    kid: keys.kid,
  };
  if (options.typHeader !== undefined) header.typ = options.typHeader;
  if (options.crit !== undefined) header.crit = options.crit;
  const claims: Record<string, unknown> = {
    iss: options.issuer ?? TEST_ISSUER,
    aud: options.aud ?? TEST_AUD,
    type: options.type ?? "app",
    sub: options.sub ?? "test-subject",
    exp: now + (options.expShiftSeconds ?? 3600),
    iat: now + (options.iatShiftSeconds ?? 0),
  };
  if (options.email !== undefined) claims.email = options.email;
  if (options.commonName !== undefined) claims.common_name = options.commonName;
  if (options.nbf !== undefined) claims.nbf = options.nbf;

  const headerPart = encodeJson(header);
  const claimsPart = encodeJson(claims);
  const data = new TextEncoder().encode(`${headerPart}.${claimsPart}`);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(keys.privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, data);
  return `${headerPart}.${claimsPart}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function seedIdentity(
  db: D1Database,
  operatorEmail = OPERATOR_EMAIL,
  adminEmail = ADMIN_EMAIL,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO users (username, password_hash, role) VALUES ('mom', 'cloud-access-only', 'Operator'), ('katte', 'cloud-access-only', 'Admin')",
    )
    .run();
  await db
    .prepare("INSERT INTO user_emails (email, user_id) VALUES (?1, 1), (?2, 2)")
    .bind(operatorEmail, adminEmail)
    .run();
}
