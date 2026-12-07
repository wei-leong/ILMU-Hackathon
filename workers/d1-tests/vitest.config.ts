import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";
import { stabilizeTestLoopback } from "../test-loopback";

stabilizeTestLoopback();

export default defineWorkersConfig({
  test: {
    name: "d1-tests",
    include: ["workers/d1-tests/**/*.test.ts"],
    poolOptions: {
      workers: {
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
