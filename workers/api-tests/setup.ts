/**
 * Shared api-tests setup: applies migrations into the D1 binding, activates
 * cloudflare:test fetchMock to serve the synthetic JWKS at /cdn-cgi/access/certs,
 * and exposes request helpers over SELF targeting the real workers/index.ts entry.
 */

import { applyD1Migrations, env, fetchMock, SELF } from "cloudflare:test";
import { MIGRATIONS } from "../generated/migrations";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    BOKLI_DB: D1Database;
    ACCESS_ISSUER: string;
    ACCESS_AUD: string;
    ACCESS_ALLOWED_EMAILS: string;
    ACCESS_HEALTH_SERVICE_ID: string;
    APP_VERSION: string;
    ILMU_API_KEY?: string;
    ILMU_API_BASE_URL?: string;
    ILMU_MODEL?: string;
  }
}

const migrations = Object.entries(MIGRATIONS).map(([name, sql]) => ({
  name,
  queries: sql
    .split("--> statement-breakpoint")
    .map((chunk) => chunk.trim())
    .filter(Boolean),
}));

export async function applyMigrationsOnce(): Promise<void> {
  await applyD1Migrations(env.BOKLI_DB, migrations, "d1_migrations");
}

let activeJwksJson = '{"keys":[]}';
let jwksInterceptorInstalled = false;

/**
 * Activate fetchMock and serve `jwksJson` at the test issuer's
 * `/cdn-cgi/access/certs` endpoint with network connections disabled.
 */
export function installTestJwks(jwksJson: string): void {
  activeJwksJson = jwksJson;
  if (jwksInterceptorInstalled) return;
  jwksInterceptorInstalled = true;
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get("https://bokli-test.cloudflareaccess.com")
    .intercept({ path: "/cdn-cgi/access/certs", method: "GET" })
    .reply(() => ({
      statusCode: 200,
      data: activeJwksJson,
      responseOptions: { headers: { "content-type": "application/json" } },
    }))
    .persist();
}

export const api = {
  get(path: string, jwt?: string, extraHeaders?: Record<string, string>): Promise<Response> {
    return SELF.fetch(`https://bokli.test${path}`, {
      method: "GET",
      headers: {
        ...(jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {}),
        ...(extraHeaders ?? {}),
      },
    });
  },
  post(path: string, jwt: string, body: unknown, extraHeaders?: Record<string, string>): Promise<Response> {
    return SELF.fetch(`https://bokli.test${path}`, {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": jwt,
        "Content-Type": "application/json",
        "X-Bokli-Api-Generation": "cloud-v1",
        "Sec-Fetch-Site": "same-origin",
        Origin: "https://bokli.test",
        ...(extraHeaders ?? {}),
      },
      body: JSON.stringify(body),
    });
  },
  delete(path: string, jwt: string, body: unknown | null, extraHeaders?: Record<string, string>): Promise<Response> {
    return SELF.fetch(`https://bokli.test${path}`, {
      method: "DELETE",
      headers: {
        "Cf-Access-Jwt-Assertion": jwt,
        ...(body === null ? {} : { "Content-Type": "application/json" }),
        "X-Bokli-Api-Generation": "cloud-v1",
        "Sec-Fetch-Site": "same-origin",
        Origin: "https://bokli.test",
        ...(extraHeaders ?? {}),
      },
      ...(body === null ? {} : { body: JSON.stringify(body) }),
    });
  },
};

export { env, fetchMock };
