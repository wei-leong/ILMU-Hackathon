/**
 * Cloudflare Worker entry: routes /api/* between health, Access auth, D1 reads,
 * and atomic D1 batch writes. Static assets are served by the Workers assets binding.
 */

import {
  checkActorHeader,
  checkEnv,
  handleHealth,
  jsonError,
  lookupIdentity,
  resolveDemoIdentity,
  verifyAccess,
  type WorkerEnv,
} from "./auth";
import { handleAiParse } from "./ai-parse";
import { handleRead } from "./reads";
import { handleWrite } from "./writes";

export type { WorkerEnv };

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return new Response("Not Found", { status: 404 });
    }
    const envCheck = checkEnv(env);
    if (!envCheck.ok) return envCheck.response;
    const { env: checkedEnv, allowedEmails, demoMode } = envCheck;

    if (url.pathname === "/api/health") {
      return handleHealth(request, checkedEnv);
    }
    const isAiParse = url.pathname === "/api/ai/parse-entry";
    if (!isAiParse && !url.pathname.startsWith("/api/cloud-v1/")) {
      return jsonError("notFound");
    }

    let identityResult;
    if (demoMode) {
      identityResult = await resolveDemoIdentity(request, checkedEnv.BOKLI_DB);
    } else {
      const verify = await verifyAccess(request, checkedEnv);
      if (!verify.ok) return jsonError(verify.code);
      identityResult = await lookupIdentity(checkedEnv.BOKLI_DB, verify.claims, allowedEmails);
    }
    if (!identityResult.ok) return identityResult.response;

    const actorMismatch = checkActorHeader(request, identityResult.identity);
    if (actorMismatch) return actorMismatch;

    if (isAiParse) {
      return handleAiParse(request, url, checkedEnv);
    }

    if (request.method === "GET" || request.method === "HEAD") {
      return handleRead(request, url, checkedEnv, identityResult.identity);
    }
    return handleWrite(request, url, checkedEnv, identityResult.identity, identityResult.email);
  },

  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    if (typeof env.HEALTHCHECK_URL !== "string" || !env.HEALTHCHECK_URL.startsWith("https://")) return;
    let ok = false;
    try {
      await env.BOKLI_DB.prepare("SELECT 1").first();
      ok = true;
    } catch {
      // Reported to external dead-man monitor below.
    }
    const target = ok ? env.HEALTHCHECK_URL : `${env.HEALTHCHECK_URL}/fail`;
    ctx.waitUntil(
      fetch(target, { method: "GET", signal: AbortSignal.timeout(10_000) }).then(
        () => undefined,
        () => undefined,
      ),
    );
  },
};

export default worker;
