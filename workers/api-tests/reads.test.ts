/**
 * Read endpoint tests: sheets, dashboard, expenses, close, history, and
 * invalid query parameter rejection.
 */

import { beforeAll, describe, expect, test } from "vitest";
import {
  ADMIN_EMAIL,
  generateTestKeys,
  OPERATOR_EMAIL,
  seedIdentity,
  signTestJwt,
  type TestKeys,
} from "./jwt-fixtures";
import { api, applyMigrationsOnce, env, installTestJwks } from "./setup";

let keys: TestKeys;
let momJwt: string;
let adminJwt: string;

beforeAll(async () => {
  await applyMigrationsOnce();
  await seedIdentity(env.BOKLI_DB);
  keys = await generateTestKeys();
  installTestJwks(keys.jwksJson);
  momJwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
  adminJwt = await signTestJwt(keys, { email: ADMIN_EMAIL });
});

describe("read endpoints", () => {
  test("GET /sheets returns null data and clamps future/invalid dates to todayKl", async () => {
    const res = await api.get("/api/cloud-v1/sheets?date=2099-01-01", momJwt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { date: string; todayKl: string; isClosed: boolean; data: unknown };
    expect(body.date).toBe(body.todayKl);
    expect(body.isClosed).toBe(false);
    expect(body.data).toBeNull();
  });

  test("rejects unknown or duplicate query parameters with 400 invalidQuery", async () => {
    const unknown = await api.get("/api/cloud-v1/sheets?foo=bar", momJwt);
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { code: string }).code).toBe("invalidQuery");

    const dup = await api.get("/api/cloud-v1/dashboard?month=2026-01&month=2026-02", momJwt);
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { code: string }).code).toBe("invalidQuery");
  });

  test("dashboard, expenses, close, and history reflect saved sheets, expenses, and closes", async () => {
    const saveSheet = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      {
        date: "2026-02-10",
        cashSen: 50000,
        tngSen: 20000,
        costLines: [
          { amountSen: 15000, category: "restock", note: "ayam" },
          { amountSen: 3000, category: "gas", note: null },
        ],
      },
      { "Idempotency-Key": "read-test-sheet-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(saveSheet.status).toBe(201);

    const addExp = await api.post(
      "/api/cloud-v1/expenses",
      momJwt,
      { month: "2026-02", type: "rental", amountSen: 25000, note: null },
      { "Idempotency-Key": "read-test-exp-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(addExp.status).toBe(201);

    // Dashboard for 2026-02
    const dashRes = await api.get("/api/cloud-v1/dashboard?month=2026-02", momJwt);
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      activeMonth: string;
      tile: { revenueSen: number; dailyCostSen: number; grossSen: number; operatingSen: number; netSen: number; status: string };
      split: { cashSen: number; tngSen: number; totalSen: number };
      costByCategory: Record<string, number>;
      trend: { date: string; revenueSen: number; costSen: number }[];
    };
    expect(dash.activeMonth).toBe("2026-02");
    expect(dash.tile).toMatchObject({
      revenueSen: 70000,
      dailyCostSen: 18000,
      grossSen: 52000,
      operatingSen: 25000,
      netSen: 27000,
      status: "open",
    });
    expect(dash.split).toEqual({ cashSen: 50000, tngSen: 20000, totalSen: 70000 });
    expect(dash.costByCategory.restock).toBe(15000);
    expect(dash.costByCategory.gas).toBe(3000);
    expect(dash.costByCategory.other).toBe(0);
    expect(dash.trend).toEqual([{ date: "2026-02-10", revenueSen: 70000, costSen: 18000 }]);

    // Expenses for 2026-02
    const expRes = await api.get("/api/cloud-v1/expenses?month=2026-02", momJwt);
    expect(expRes.status).toBe(200);
    const exp = (await expRes.json()) as {
      expenses: { type: string; amountSen: number }[];
      summary: { grossSen: number; operatingSen: number; netSen: number };
      isClosed: boolean;
    };
    expect(exp.expenses).toHaveLength(1);
    expect(exp.summary).toEqual({ grossSen: 52000, operatingSen: 25000, netSen: 27000 });
    expect(exp.isClosed).toBe(false);

    // Close preview for 2026-02
    const closeRes = await api.get("/api/cloud-v1/close?month=2026-02", adminJwt);
    expect(closeRes.status).toBe(200);
    const close = (await closeRes.json()) as {
      financials: { netSen: number };
      hasSheetsInMonth: boolean;
      userRole: string;
      closeRecord: unknown;
    };
    expect(close.financials.netSen).toBe(27000);
    expect(close.hasSheetsInMonth).toBe(true);
    expect(close.userRole).toBe("Admin");
    expect(close.closeRecord).toBeNull();

    // Close 2026-02 and verify empty date inside closed month still reports isClosed: true
    const closed = await api.post(
      "/api/cloud-v1/close",
      momJwt,
      { month: "2026-02", cashOnHandSen: 17000, tngOnHandSen: 10000 },
      { "Idempotency-Key": "read-test-close-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(closed.status).toBe(201);

    const emptyDayInClosedMonth = await api.get("/api/cloud-v1/sheets?date=2026-02-11", momJwt);
    expect(emptyDayInClosedMonth.status).toBe(200);
    expect(await emptyDayInClosedMonth.json()).toMatchObject({
      date: "2026-02-11",
      isClosed: true,
      data: null,
    });

    const histRes = await api.get("/api/cloud-v1/history", momJwt);
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as { month: string; status: string; balanced: boolean }[];
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ month: "2026-02", status: "closed", balanced: true });
  });
});
