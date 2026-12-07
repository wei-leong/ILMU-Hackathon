/**
 * YTL ILMU AI parser endpoint tests (POST /api/ai/parse-entry).
 * Uses cloudflare:test fetchMock so no live internet calls occur.
 */

import { beforeAll, describe, expect, test } from "vitest";
import worker from "../index";
import {
  generateTestKeys,
  HEALTH_SERVICE_ID,
  OPERATOR_EMAIL,
  seedIdentity,
  signTestJwt,
  type TestKeys,
} from "./jwt-fixtures";
import { api, applyMigrationsOnce, env, fetchMock, installTestJwks } from "./setup";

let keys: TestKeys;
let momJwt: string;

beforeAll(async () => {
  await applyMigrationsOnce();
  await seedIdentity(env.BOKLI_DB);
  keys = await generateTestKeys();
  installTestJwks(keys.jwksJson);
  momJwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
});

function makeAiRequest(body: unknown, jwt?: string, extraHeaders?: Record<string, string>): Request {
  return new Request("https://bokli.test/api/ai/parse-entry", {
    method: "POST",
    headers: {
      ...(jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {}),
      "Content-Type": "application/json",
      "X-Bokli-Api-Generation": "cloud-v1",
      "Sec-Fetch-Site": "same-origin",
      Origin: "https://bokli.test",
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/ai/parse-entry", () => {
  test("rejects unauthenticated requests (401) and service tokens (403)", async () => {
    const unauth = await worker.fetch(makeAiRequest({ text: "beli ayam 45" }), {
      ...env,
      ILMU_API_KEY: "test-key",
    });
    expect(unauth.status).toBe(401);

    const svcJwt = await signTestJwt(keys, {
      commonName: HEALTH_SERVICE_ID,
      sub: "",
      type: "app",
    });
    const svcRes = await worker.fetch(makeAiRequest({ text: "beli ayam 45" }, svcJwt), {
      ...env,
      ILMU_API_KEY: "test-key",
    });
    expect(svcRes.status).toBe(403);
  });

  test("rejects missing CSRF marker (403) and empty/oversize input (400 aiInvalidInput)", async () => {
    const noMarker = await api.post(
      "/api/ai/parse-entry",
      momJwt,
      { text: "beli ayam 45" },
      { "X-Bokli-Api-Generation": "invalid" },
    );
    expect(noMarker.status).toBe(403);

    const empty = await api.post("/api/ai/parse-entry", momJwt, { text: "   " });
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { code: string }).code).toBe("aiInvalidInput");

    const tooLong = await api.post("/api/ai/parse-entry", momJwt, { text: "a".repeat(1001) });
    expect(tooLong.status).toBe(400);
    expect(((await tooLong.json()) as { code: string }).code).toBe("aiInvalidInput");
  });

  test("returns 503 aiNotConfigured when ILMU_API_KEY is absent", async () => {
    const res = await api.post("/api/ai/parse-entry", momJwt, {
      text: "beli ayam 45 ringgit, ais 8, sales pagi 210",
    });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("aiNotConfigured");
  });

  test("parses rojak Malay/Manglish note deterministically into integer sen and coerces unknown categories", async () => {
    fetchMock
      .get("https://api.ilmu.ai")
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(200, {
        choices: [
          {
            message: {
              content:
                '```json\n{"cashMyr":"210.50","tngMyr":"85","costLines":[{"category":"restock","amountMyr":"45","note":"ayam"},{"category":"restock","amountMyr":"8.50","note":"ais"},{"category":"unknown_cat","amountMyr":"12","note":null}],"expenses":[{"type":"rental","amountMyr":"1200","note":"gerai"}],"unparsedNotes":[]}\n```',
            },
          },
        ],
      });

    const res = await worker.fetch(
      makeAiRequest({ text: "beli ayam 45 ringgit, ais 8.50, sales pagi 210.50, tng 85, sewa gerai 1200" }, momJwt),
      { ...env, ILMU_API_KEY: "test-ilmu-secret", ILMU_MODEL: "ILMU-GLM-5.3-Flash" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      cashSen: number;
      tngSen: number;
      costLines: { category: string; amountSen: number; note: string | null }[];
      expenses: { type: string; amountSen: number; note: string | null }[];
      model: string;
    };
    expect(body.cashSen).toBe(21050);
    expect(body.tngSen).toBe(8500);
    expect(body.costLines).toEqual([
      { category: "restock", amountSen: 4500, note: "ayam" },
      { category: "restock", amountSen: 850, note: "ais" },
      { category: "other", amountSen: 1200, note: "unknown_cat" },
    ]);
    expect(body.expenses).toEqual([{ type: "rental", amountSen: 120000, note: "gerai" }]);
    expect(body.model).toBe("ILMU-GLM-5.3-Flash");
  });

  test("returns 503 aiUnavailable on upstream 500 and 422 aiParseFailed on malformed JSON", async () => {
    fetchMock
      .get("https://api.ilmu.ai")
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(500, { error: "upstream error" });

    const errRes = await worker.fetch(makeAiRequest({ text: "beli ais 8" }, momJwt), {
      ...env,
      ILMU_API_KEY: "test-ilmu-secret",
    });
    expect(errRes.status).toBe(503);
    expect(((await errRes.json()) as { code: string }).code).toBe("aiUnavailable");

    fetchMock
      .get("https://api.ilmu.ai")
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(200, { choices: [{ message: { content: "not json at all" } }] });

    const badJson = await worker.fetch(makeAiRequest({ text: "beli ais 8" }, momJwt), {
      ...env,
      ILMU_API_KEY: "test-ilmu-secret",
    });
    expect(badJson.status).toBe(422);
    expect(((await badJson.json()) as { code: string }).code).toBe("aiParseFailed");
  });

  test("auto-discovers available model from /v1/models when configured model returns 404", async () => {
    const pool = fetchMock.get("https://api.ilmu.ai");
    pool
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(404, { error: { message: "Model not found" } });
    pool
      .intercept({ path: "/v1/models", method: "GET" })
      .reply(200, { data: [{ id: "ilmu-glm-5.3-flash" }, { id: "ilmu/nemo-super" }] });
    pool
      .intercept({ path: "/v1/chat/completions", method: "POST" })
      .reply(200, {
        choices: [
          {
            message: {
              content: '{"cashMyr":"400","tngMyr":null,"costLines":[{"category":"restock","amountMyr":"60","note":"ayam"}],"expenses":[],"unparsedNotes":[]}',
            },
          },
        ],
      });

    const res = await worker.fetch(
      makeAiRequest({ text: "Beli ayam 60 ringgit, cash 400" }, momJwt),
      { ...env, ILMU_API_KEY: "test-ilmu-secret", ILMU_MODEL: "ILMU-GLM-5.3-Flash" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { cashSen: number; model: string; costLines: { amountSen: number }[] };
    expect(body.cashSen).toBe(40000);
    expect(body.costLines[0]?.amountSen).toBe(6000);
    expect(body.model).toBe("ilmu-glm-5.3-flash");
  });
});
