/**
 * Keep-alive loopback fix for @cloudflare/vitest-pool-workers.
 *
 * vitest-pool-workers runs tests inside workerd; fetching the worker's own
 * HTTP routes via 127.0.0.1 can hang when the runtime pauses between tests.
 * This helper pings a cheap endpoint before the first fetch of each test file
 * to force the pool to keep the isolate alive while the request is in flight.
 */

declare global {
  var __bokliLoopbackReady: boolean | undefined;
}

export const LOOPBACK_PING_PATH = "/cdn-cgi/trace";

/** Ping a trivial route once per isolate to wake the loopback keep-alive. */
export async function ensureLoopback(baseURL: string): Promise<void> {
  if (globalThis.__bokliLoopbackReady) return;
  try {
    await fetch(`${baseURL.replace(/\/$/, "")}${LOOPBACK_PING_PATH}`).then(
      (response) => response.arrayBuffer(),
      () => undefined,
    );
  } catch {
    // Best-effort wake-up; failures surface in the actual test fetch.
  }
  globalThis.__bokliLoopbackReady = true;
}
