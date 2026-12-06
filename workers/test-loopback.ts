/**
 * Keep-alive loopback fix for @cloudflare/vitest-pool-workers and Miniflare.
 */
import http from "node:http";

const originalCreateServer = http.createServer;
let loopbackStabilized = false;

/** Zeroes keepAliveTimeout on Miniflare's `#handleLoopback` HTTP server. */
export function stabilizeTestLoopback(): void {
  if (loopbackStabilized) return;
  loopbackStabilized = true;
  http.createServer = ((...args: Parameters<typeof originalCreateServer>) => {
    const server = Reflect.apply(originalCreateServer, http, args) as http.Server;
    const listener = args.find((arg) => typeof arg === "function");
    if (typeof listener === "function" && listener.name === "#handleLoopback") {
      server.keepAliveTimeout = 0;
    }
    return server;
  }) as typeof originalCreateServer;
}
