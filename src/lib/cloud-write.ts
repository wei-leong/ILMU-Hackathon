/**
 * Low-level durable cloud mutation transport.
 *
 * Guarantees at most ONE status resolution and ONE bounded same-key retry
 * when a write fails with a network drop, truncated body, or 5xx response.
 */

import {
  cloudOperations,
  type CloudOperationName,
  type OperationStatusResponse,
} from "./cloud-contract";

export const CLOUD_API_PREFIX = "/api/cloud-v1";

export class CloudOutcomeUnknownError extends Error {
  constructor(readonly operationId: string | null) {
    super("Write outcome unknown; retain the draft and operation ID for authenticated status resolution");
    this.name = "CloudOutcomeUnknownError";
  }
}

function resolveOperation(method: string, pathname: string): CloudOperationName | null {
  for (const def of Object.values(cloudOperations)) {
    if (def.method === method && def.path === pathname) return def.operation;
  }
  return null;
}

async function consumeCompleteResponse(reply: Response): Promise<Response> {
  if (reply.status >= 200 && reply.status < 300) {
    const body: unknown = await reply.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Incomplete cloud result");
    }
    return new Response(JSON.stringify(body), {
      status: reply.status,
      headers: reply.headers,
    });
  }
  return reply;
}

/**
 * Send one cloud mutation request with CSRF marker and bounded recovery:
 * - Reads 2xx JSON inside the recovery boundary so dropped/truncated bodies trigger recovery.
 * - On network failure or 5xx: queries `/api/cloud-v1/operations/status`, then
 *   returns the committed receipt or executes at most one same-key retry.
 */
export async function sendCloudWrite(
  request: Request,
  fetchImpl: (input: Request) => Promise<Response> = (req) => fetch(req as unknown as RequestInfo),
): Promise<Response> {
  const url = new URL(request.url);
  const operation = resolveOperation(request.method, url.pathname);
  if (!url.pathname.startsWith(`${CLOUD_API_PREFIX}/`) || !operation) {
    throw new Error("Unsupported cloud mutation path");
  }

  const key = request.headers.get("Idempotency-Key");
  const actor = request.headers.get("X-Bokli-Actor-Id");
  if (
    key &&
    (!actor ||
      !Number.isSafeInteger(Number(actor)) ||
      Number(actor) < 1 ||
      String(Number(actor)) !== actor)
  ) {
    throw new Error("Persist the mapped actor ID with the durable operation before sending");
  }

  const headers = new Headers(request.headers);
  headers.set("X-Bokli-Api-Generation", "cloud-v1");
  const durable = new Request(request, {
    headers,
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
  });

  let firstReply: Response | undefined;
  try {
    firstReply = await consumeCompleteResponse(await fetchImpl(durable.clone() as unknown as Request));
  } catch {
    // Dropped connection or truncated 2xx body: check server status below.
  }
  if (firstReply && firstReply.status < 500) return firstReply;
  if (!key) throw new CloudOutcomeUnknownError(null);

  const statusUrl = new URL(`${CLOUD_API_PREFIX}/operations/status`, url.origin);
  statusUrl.searchParams.set("operation", operation);
  statusUrl.searchParams.set("operationId", key);

  const statusHeaders: Record<string, string> = { "X-Bokli-Actor-Id": actor! };
  const demoRole = request.headers.get("X-Bokli-Demo-Role");
  if (demoRole === "Operator" || demoRole === "Admin") {
    statusHeaders["X-Bokli-Demo-Role"] = demoRole;
  }

  let status: OperationStatusResponse;
  try {
    const statusReply = await fetchImpl(
      new Request(statusUrl, {
        headers: statusHeaders,
        credentials: "same-origin",
        mode: "same-origin",
        cache: "no-store",
      }),
    );
    if (!statusReply.ok) throw new Error("status_http");
    status = (await statusReply.json()) as OperationStatusResponse;
    if (status.saved !== true && status.saved !== false) throw new Error("status_shape");
    if (
      status.saved &&
      (![200, 201].includes(status.status ?? 0) ||
        !status.result ||
        typeof status.result !== "object" ||
        Array.isArray(status.result))
    ) {
      throw new Error("status_result");
    }
  } catch {
    throw new CloudOutcomeUnknownError(key);
  }

  if (status.saved) {
    return Response.json(status.result, { status: status.status ?? 200 });
  }

  try {
    const retry = await consumeCompleteResponse(await fetchImpl(durable.clone() as unknown as Request));
    if (retry.status < 500) return retry;
  } catch {
    // Bounded retry also lost its reply; caller keeps draft + key for next tap.
  }
  throw new CloudOutcomeUnknownError(key);
}
