/**
 * Write endpoint tests: CSRF/Origin enforcement, sheet save/merge/delete,
 * optimistic concurrency, expense add/merge/delete, month close/lock/reopen,
 * and Admin-only reopen enforcement.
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

describe("mutation security headers", () => {
  test("rejects missing/mismatched Origin or X-Bokli-Api-Generation with 403", async () => {
    const badOrigin = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-03-01", cashSen: 1000, tngSen: 0, costLines: [] },
      { Origin: "https://evil.example", "Idempotency-Key": "sec-1" },
    );
    expect(badOrigin.status).toBe(403);

    const badMarker = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-03-01", cashSen: 1000, tngSen: 0, costLines: [] },
      { "X-Bokli-Api-Generation": "wrong", "Idempotency-Key": "sec-2" },
    );
    expect(badMarker.status).toBe(403);
  });
});

describe("Daily Sheet save and delete", () => {
  test("saves, merges duplicate Cost Lines, enforces otherNoteRequired, and deletes with optimistic lock", async () => {
    const missingNote = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-03-05", cashSen: 10000, tngSen: 0, costLines: [{ amountSen: 500, category: "other", note: "  " }] },
      { "Idempotency-Key": "sheet-bad-other", "X-Bokli-Actor-Id": "1" },
    );
    expect(missingNote.status).toBe(400);
    expect(((await missingNote.json()) as { code: string }).code).toBe("otherNoteRequired");

    const saved = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      {
        date: "2026-03-05",
        cashSen: 30000,
        tngSen: 10000,
        costLines: [
          { amountSen: 4500, category: "restock", note: " ayam " },
          { amountSen: 1500, category: "restock", note: "ayam" },
          { amountSen: 2800, category: "gas", note: null },
        ],
      },
      { "Idempotency-Key": "sheet-save-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(saved.status).toBe(201);
    const body = (await saved.json()) as {
      sheet: { id: number; updatedAt: string };
      costLines: { amountSen: number; category: string; note: string | null }[];
      totalCostSen: number;
      totalRevenueSen: number;
      grossProfitSen: number;
    };
    expect(body.costLines).toHaveLength(2);
    expect(body.costLines[0]).toMatchObject({ category: "restock", note: "ayam", amountSen: 6000 });
    expect(body.totalRevenueSen).toBe(40000);
    expect(body.totalCostSen).toBe(8800);
    expect(body.grossProfitSen).toBe(31200);

    // Stale updatedAt delete is rejected 409 sheetChanged
    const staleDel = await api.delete(
      `/api/cloud-v1/sheets?date=2026-03-05&id=${body.sheet.id}&updatedAt=1999-01-01T00:00:00.000Z`,
      momJwt,
      null,
      { "Idempotency-Key": "sheet-del-stale", "X-Bokli-Actor-Id": "1" },
    );
    expect(staleDel.status).toBe(409);
    expect(((await staleDel.json()) as { code: string }).code).toBe("sheetChanged");

    // Matching updatedAt deletes cleanly
    const okDel = await api.delete(
      `/api/cloud-v1/sheets?date=2026-03-05&id=${body.sheet.id}&updatedAt=${encodeURIComponent(body.sheet.updatedAt)}`,
      momJwt,
      null,
      { "Idempotency-Key": "sheet-del-ok", "X-Bokli-Actor-Id": "1" },
    );
    expect(okDel.status).toBe(200);
    expect(await okDel.json()).toEqual({ deleted: true, date: "2026-03-05" });
  });
});

describe("Operating Expenses add, merge, and delete", () => {
  test("inserts, merges identical (month, type, note) rows, and bulk deletes", async () => {
    const first = await api.post(
      "/api/cloud-v1/expenses",
      momJwt,
      { month: "2026-04", type: "utilities", amountSen: 12000, note: "TNB" },
      { "Idempotency-Key": "exp-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { expense: { id: number; amountSen: number }; merged: boolean; alreadySaved: boolean };
    expect(firstBody.merged).toBe(false);
    expect(firstBody.alreadySaved).toBe(false);
    expect(firstBody.expense.amountSen).toBe(12000);

    const merged = await api.post(
      "/api/cloud-v1/expenses",
      momJwt,
      { month: "2026-04", type: "utilities", amountSen: 3500, note: " TNB " },
      { "Idempotency-Key": "exp-2", "X-Bokli-Actor-Id": "1" },
    );
    expect(merged.status).toBe(200);
    const mergedBody = (await merged.json()) as { expense: { id: number; amountSen: number }; merged: boolean; alreadySaved: boolean };
    expect(mergedBody.merged).toBe(true);
    expect(mergedBody.alreadySaved).toBe(false);
    expect(mergedBody.expense.id).toBe(firstBody.expense.id);
    expect(mergedBody.expense.amountSen).toBe(15500);

    const del = await api.delete(
      "/api/cloud-v1/expenses",
      momJwt,
      { ids: [firstBody.expense.id] },
      { "Idempotency-Key": "exp-del-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ deleted: 1 });
  });
});

describe("Month Close, locks, and Admin-only reopen", () => {
  test("enforces variance note, locks writes, restricts reopen to Admin, and allows re-close", async () => {
    const sheet = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-05-02", cashSen: 20000, tngSen: 5000, costLines: [] },
      { "Idempotency-Key": "mc-sheet-1", "X-Bokli-Actor-Id": "1" },
    );
    expect(sheet.status).toBe(201);

    // Unbalanced without note -> 400 varianceNoteRequired
    const noNote = await api.post(
      "/api/cloud-v1/close",
      momJwt,
      { month: "2026-05", cashOnHandSen: 10000, tngOnHandSen: 5000 },
      { "Idempotency-Key": "mc-close-nonote", "X-Bokli-Actor-Id": "1" },
    );
    expect(noNote.status).toBe(400);
    expect(((await noNote.json()) as { code: string }).code).toBe("varianceNoteRequired");

    // Unbalanced WITH note succeeds with warning
    const closed = await api.post(
      "/api/cloud-v1/close",
      momJwt,
      { month: "2026-05", cashOnHandSen: 10000, tngOnHandSen: 5000, note: "missing receipt" },
      { "Idempotency-Key": "mc-close-ok", "X-Bokli-Actor-Id": "1" },
    );
    expect(closed.status).toBe(201);
    const closedBody = (await closed.json()) as { balanced: boolean; differenceSen: number; warning?: string };
    expect(closedBody.balanced).toBe(false);
    expect(closedBody.differenceSen).toBe(-10000);
    expect(closedBody.warning).toContain("Reconciliation mismatch");

    // Further writes into 2026-05 are blocked 409 monthClosed
    const blocked = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-05-03", cashSen: 1000, tngSen: 0, costLines: [] },
      { "Idempotency-Key": "mc-blocked", "X-Bokli-Actor-Id": "1" },
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { code: string }).code).toBe("monthClosed");

    // Operator cannot reopen -> 403 forbidden
    const opReopen = await api.post(
      "/api/cloud-v1/close/reopen",
      momJwt,
      { month: "2026-05", reason: "fix typo" },
      { "Idempotency-Key": "mc-reopen-op", "X-Bokli-Actor-Id": "1" },
    );
    expect(opReopen.status).toBe(403);

    // Admin can reopen -> 200
    const adminReopen = await api.post(
      "/api/cloud-v1/close/reopen",
      adminJwt,
      { month: "2026-05", reason: "add missed receipt" },
      { "Idempotency-Key": "mc-reopen-admin", "X-Bokli-Actor-Id": "2" },
    );
    expect(adminReopen.status).toBe(200);

    // Now writes succeed again and month can be re-closed cleanly
    const sheet2 = await api.post(
      "/api/cloud-v1/sheets",
      momJwt,
      { date: "2026-05-03", cashSen: 5000, tngSen: 0, costLines: [] },
      { "Idempotency-Key": "mc-sheet-2", "X-Bokli-Actor-Id": "1" },
    );
    expect(sheet2.status).toBe(201);

    const reclose = await api.post(
      "/api/cloud-v1/close",
      adminJwt,
      { month: "2026-05", cashOnHandSen: 25000, tngOnHandSen: 5000 },
      { "Idempotency-Key": "mc-reclose", "X-Bokli-Actor-Id": "2" },
    );
    expect(reclose.status).toBe(201);
    expect(((await reclose.json()) as { balanced: boolean }).balanced).toBe(true);
  });
});
