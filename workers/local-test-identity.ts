/**
 * Local-only test entry for `scripts/cloud-local.mjs --test-identity`.
 *
 * Answers the JWKS fetch for the single synthetic local issuer using the
 * ephemeral RSA public key injected via LOCAL_TEST_JWKS, then delegates
 * directly to the real production Worker in `workers/index.ts`.
 * Refuses any other issuer or APP_VERSION.
 */

import worker, { type WorkerEnv } from "./index";

const LOCAL_TEST_ISSUER = "https://bokli-local-test.cloudflareaccess.com";
const realFetch = globalThis.fetch;

export interface LocalTestEnv extends WorkerEnv {
  LOCAL_TEST_JWKS?: string;
}

const localTestWorker = {
  fetch(request: Request, env: LocalTestEnv): Promise<Response> | Response {
    if (
      env.ACCESS_ISSUER !== LOCAL_TEST_ISSUER ||
      env.APP_VERSION !== "local" ||
      typeof env.LOCAL_TEST_JWKS !== "string" ||
      env.LOCAL_TEST_JWKS === ""
    ) {
      return new Response("Local test identity only", { status: 503 });
    }
    const jwks = env.LOCAL_TEST_JWKS;
    globalThis.fetch = (input, init) => {
      const targetUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (targetUrl === `${LOCAL_TEST_ISSUER}/cdn-cgi/access/certs`) {
        return Promise.resolve(
          new Response(jwks, {
            status: 200,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          }),
        );
      }
      return realFetch(input, init);
    };
    return worker.fetch(request, env);
  },
};

export default localTestWorker;
