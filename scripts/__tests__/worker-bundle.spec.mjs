import { expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

it("keeps alternate deployment URLs disabled and routes /api/* ahead of assets", () => {
  const raw = fs.readFileSync("workers/wrangler.json", "utf8");
  const config = JSON.parse(raw);
  expect(config.workers_dev).toBe(false);
  expect(config.preview_urls).toBe(false);
  expect(config.routes).toEqual([]);
  expect(config.assets).toEqual({
    directory: "../out",
    run_worker_first: ["/api/*"],
    not_found_handling: "none",
  });
  expect(config.vars).toBeUndefined();
  expect(config.d1_databases).toBeUndefined();
  expect(config.triggers).toBeUndefined();
  expect(config.account_id).toBeUndefined();
  expect(raw).not.toMatch(/@|secret|token|password|ILMU_API_KEY/i);
});

it("bundles workers/index.ts cleanly without test harnesses or Node built-ins", async () => {
  const result = await build({
    entryPoints: ["workers/index.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    metafile: true,
  });
  const inputs = Object.keys(result.metafile.inputs);
  expect(inputs).toContain("workers/auth.ts");
  expect(inputs).toContain("workers/reads.ts");
  expect(inputs).toContain("workers/writes.ts");
  expect(inputs).toContain("workers/ai-parse.ts");
  for (const input of inputs) {
    expect(input).not.toMatch(
      /api-tests|d1-tests|test-loopback|local-test-identity|\.test\.|better-sqlite3|node:/,
    );
  }
  expect(result.outputFiles[0].text).not.toMatch(
    /LOCAL_TEST_JWKS|__bokliTestJwks|__bokliLocalJwks|cloudflare:test/,
  );
  expect(path.resolve("workers", JSON.parse(fs.readFileSync("workers/wrangler.json", "utf8")).main)).toBe(
    path.resolve("workers/index.ts"),
  );
});
