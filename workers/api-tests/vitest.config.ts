import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";
import { stabilizeTestLoopback } from "../test-loopback";

stabilizeTestLoopback();

const configDir = path.dirname(fileURLToPath(import.meta.url));

export default defineWorkersConfig({
  test: {
    name: "api-tests",
    include: ["workers/api-tests/**/*.test.ts"],
    setupFiles: ["workers/api-tests/setup.ts"],
    poolOptions: {
      workers: {
        main: path.resolve(configDir, "../index.ts"),
        singleWorker: true,
        isolatedStorage: true,
        remoteBindings: false,
        miniflare: {
          compatibilityDate: "2026-03-10",
          d1Databases: ["BOKLI_DB"],
          bindings: {
            ACCESS_ISSUER: "https://bokli-test.cloudflareaccess.com",
            ACCESS_AUD: "bokli-test",
            ACCESS_ALLOWED_EMAILS: "mom@example.invalid,admin@example.invalid",
            ACCESS_HEALTH_SERVICE_ID: "bokli-test.access",
            APP_VERSION: "test",
          },
        },
      },
    },
  },
});
