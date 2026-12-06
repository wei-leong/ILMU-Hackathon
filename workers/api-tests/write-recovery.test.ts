/**
 * Idempotency & retry recovery tests: same-key replay without double counting,
 * payload conflict rejection, cross-actor key isolation, and operations/status lookup.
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

describe("idempotent replay & status recovery", () => {
  test("expense.add replay returns alreadySaved: true without adding amount twice", async () => {
    const key = "rec-exp-1";
    const body = { month: "2026-06", type: "rental", amountSen: 80000, note: "stall" };

    const first = await api.post("/api/cloud-v1/expenses", momJwt, body, {
      "Idempotency-Key": key,
      "X-Bokli-Actor-Id": "1",
    });
    expect(first.status).toBe(201);
    const firstJson = (await first.json()) as { expense: { amountSen: number }; alreadySaved: boolean };
    expect(firstJson.expense.amountSen).toBe(80000);
    expect(firstJson.alreadySaved).toBe(false);

    // Status lookup resolves committed result
    const statusRes = await api.get(
      `/api/cloud-v1/operations/status?operation=expense.add&operationId=${key}`,
      momJwt,
      { "X-Bokli-Actor-Id": "1" },
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({
      saved: true,
      status: 200,
      result: { alreadySaved: true, expense: { amountSen: 80000 } },
    });

    // Exact replay returns 200 alreadySaved: true and DB amount stays 80000
    const replay = await api.post("/api/cloud-v1/expenses", momJwt, body, {
      "Idempotency-Key": key,
      "X-Bokli-Actor-Id": "1",
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ alreadySaved: true, expense: { amountSen: 80000 } });

    const expList = await api.get("/api/cloud-v1/expenses?month=2026-06", momJwt);
    const expData = (await expList.json()) as { expenses: { amountSen: number }[] };
    expect(expData.expenses).toHaveLength(1);
    expect(expData.expenses[0]!.amountSen).toBe(80000);

    // Same key with DIFFERENT payload is rejected (400 saveError for expense.add)
    const diff = await api.post(
      "/api/cloud-v1/expenses",
      momJwt,
      { ...body, amountSen: 99999 },
      { "Idempotency-Key": key, "X-Bokli-Actor-Id": "1" },
    );
    expect(diff.status).toBe(400);

    // Same key from another actor is rejected 409 operationConflict
    const crossActor = await api.post("/api/cloud-v1/expenses", adminJwt, body, {
      "Idempotency-Key": key,
      "X-Bokli-Actor-Id": "2",
    });
    expect(crossActor.status).toBe(409);
    expect(((await crossActor.json()) as { code: string }).code).toBe("operationConflict");
  });

  test("operations/status returns saved: false for unknown key and blocks Operator from month.reopen status", async () => {
    const unknown = await api.get(
      "/api/cloud-v1/operations/status?operation=sheet.save&operationId=does-not-exist",
      momJwt,
      { "X-Bokli-Actor-Id": "1" },
    );
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ saved: false });

    const forbidden = await api.get(
      "/api/cloud-v1/operations/status?operation=month.reopen&operationId=some-key",
      momJwt,
      { "X-Bokli-Actor-Id": "1" },
    );
    expect(forbidden.status).toBe(403);
  });
});
