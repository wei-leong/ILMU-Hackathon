/**
 * Opt-in judge DEMO_MODE tests:
 * - Auto-seeds Malaysian hawker demo users, Daily Sheets, Cost Lines, and Operating Expenses when empty
 * - Resolves to Operator by default and Admin when X-Bokli-Demo-Role: Admin is sent
 * - Keeps Origin & X-Bokli-Api-Generation CSRF checks active on mutations
 * - Allows /api/ai/parse-entry without Access JWT in DEMO_MODE
 * - Leaves DEMO_MODE unset/false strictly protected by RS256 Access JWT
 */

import { beforeAll, describe, expect, test } from "vitest";
import worker, { type WorkerEnv } from "../index";
import { applyMigrationsOnce, env, fetchMock } from "./setup";

function demoEnv(extra?: Partial<WorkerEnv>): WorkerEnv {
  return {
    BOKLI_DB: env.BOKLI_DB,
    ACCESS_ISSUER: "",
    ACCESS_AUD: "",
    ACCESS_ALLOWED_EMAILS: "",
    ACCESS_HEALTH_SERVICE_ID: "",
    APP_VERSION: "demo-test",
    DEMO_MODE: "true",
    ...extra,
  };
}

beforeAll(async () => {
  await applyMigrationsOnce();
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

describe("DEMO_MODE=true", () => {
  test("auto-seeds empty DB and resolves Operator by default and Admin via X-Bokli-Demo-Role", async () => {
    const opRes = await worker.fetch(
      new Request("https://demo.workers.dev/api/cloud-v1/identity"),
      demoEnv(),
    );
    expect(opRes.status).toBe(200);
    expect(await opRes.json()).toEqual({ id: 1, role: "Operator", demoMode: true });

    const adminRes = await worker.fetch(
      new Request("https://demo.workers.dev/api/cloud-v1/identity", {
        headers: { "X-Bokli-Demo-Role": "Admin" },
      }),
      demoEnv(),
    );
    expect(adminRes.status).toBe(200);
    expect(await adminRes.json()).toEqual({ id: 2, role: "Admin", demoMode: true });

    // Seeded hawker dashboard data is immediately available
    const dashRes = await worker.fetch(
      new Request("https://demo.workers.dev/api/cloud-v1/dashboard"),
      demoEnv(),
    );
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      tile: { revenueSen: number; dailyCostSen: number; operatingSen: number };
      trend: unknown[];
    };
    expect(dash.tile.revenueSen).toBeGreaterThan(0);
    expect(dash.tile.dailyCostSen).toBeGreaterThan(0);
    expect(dash.tile.operatingSen).toBeGreaterThan(0);
    expect(dash.trend.length).toBeGreaterThanOrEqual(5);
  });

  test("enforces Origin and X-Bokli-Api-Generation CSRF checks even in DEMO_MODE", async () => {
    const badOrigin = await worker.fetch(
      new Request("https://demo.workers.dev/api/cloud-v1/expenses", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          "X-Bokli-Api-Generation": "cloud-v1",
          "Content-Type": "application/json",
          "Idempotency-Key": "demo-csrf-1",
        },
        body: JSON.stringify({ month: "2026-06", type: "rental", amountSen: 1000 }),
      }),
      demoEnv(),
    );
    expect(badOrigin.status).toBe(403);

    const noMarker = await worker.fetch(
      new Request("https://demo.workers.dev/api/cloud-v1/expenses", {
        method: "POST",
        headers: {
          Origin: "https://demo.workers.dev",
          "Content-Type": "application/json",
          "Idempotency-Key": "demo-csrf-2",
        },
        body: JSON.stringify({ month: "2026-06", type: "rental", amountSen: 1000 }),
      }),
      demoEnv(),
    );
    expect(noMarker.status).toBe(403);
  });

  test("allows /api/ai/parse-entry without Access JWT in DEMO_MODE", async () => {
    fetchMock
      .get("https://api.ilmu.ai")
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({
                cashMyr: "210",
                tngMyr: null,
                costLines: [{ category: "restock", amountMyr: "45", note: "ayam" }],
                expenses: [],
                unparsedNotes: [],
              }),
            },
          },
        ],
      });

    const aiRes = await worker.fetch(
      new Request("https://demo.workers.dev/api/ai/parse-entry", {
        method: "POST",
        headers: {
          Origin: "https://demo.workers.dev",
          "X-Bokli-Api-Generation": "cloud-v1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: "beli ayam 45 ringgit, sales pagi 210" }),
      }),
      demoEnv({ ILMU_API_KEY: "demo-secret" }),
    );
    expect(aiRes.status).toBe(200);
    expect(await aiRes.json()).toMatchObject({
      cashSen: 21000,
      costLines: [{ category: "restock", amountSen: 4500, note: "ayam" }],
    });
  });

  test("keeps strict 401 Access protection when DEMO_MODE is not 'true'", async () => {
    const res = await worker.fetch(
      new Request("https://prod.example/api/cloud-v1/identity"),
      { ...env, DEMO_MODE: "false" },
    );
    expect(res.status).toBe(401);
  });
});
