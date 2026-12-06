/**
 * Auth tests: config validation, JWT header/claim checks, signature
 * verification, identity mapping, service tokens, and the health route.
 */

import { beforeAll, describe, expect, test } from "vitest";
import {
  ADMIN_EMAIL,
  generateTestKeys,
  HEALTH_SERVICE_ID,
  OPERATOR_EMAIL,
  seedIdentity,
  signTestJwt,
  TEST_AUD,
  type TestKeys,
} from "./jwt-fixtures";
import { api, applyMigrationsOnce, env, installTestJwks } from "./setup";

let keys: TestKeys;

beforeAll(async () => {
  await applyMigrationsOnce();
  await seedIdentity(env.BOKLI_DB);
  keys = await generateTestKeys();
  installTestJwks(keys.jwksJson);
});

describe("verifyAccess", () => {
  test("missing Cf-Access-Jwt-Assertion header is 401 invalidIdentity", async () => {
    const response = await api.get("/api/cloud-v1/identity");
    expect(response.status).toBe(401);
    expect((await response.json() as { code: string }).code).toBe("invalidIdentity");
  });

  test("garbage token is 401", async () => {
    const response = await api.get("/api/cloud-v1/identity", "not.a.jwt");
    expect(response.status).toBe(401);
  });

  test("valid operator JWT maps to the seeded Operator identity", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { id: number; role: string };
    expect(body.role).toBe("Operator");
    expect(body.id).toBe(1);
  });

  test("valid admin JWT maps to the seeded Admin identity", async () => {
    const jwt = await signTestJwt(keys, { email: ADMIN_EMAIL });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { role: string };
    expect(body.role).toBe("Admin");
  });

  test("expired token is 401", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL, expShiftSeconds: -10 });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(401);
  });

  test("token with future iat is 401", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL, iatShiftSeconds: 600 });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(401);
  });

  test("wrong issuer is 401", async () => {
    const jwt = await signTestJwt(keys, {
      email: OPERATOR_EMAIL,
      issuer: "https://evil.cloudflareaccess.com",
    });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(401);
  });

  test("wrong audience is 401", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL, aud: "other-app" });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(401);
  });

  test("audience list containing the expected aud is accepted", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL, aud: [TEST_AUD, "extra"] });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(200);
  });

  test("service-token type is 401 on app routes", async () => {
    const jwt = await signTestJwt(keys, {
      email: OPERATOR_EMAIL,
      type: "app",
      commonName: "some-service",
    });
    // Service tokens (common_name set) are forbidden after verification.
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect([401, 403]).toContain(response.status);
  });

  test("unknown email is 403 unknownIdentity", async () => {
    const jwt = await signTestJwt(keys, { email: "stranger@example.invalid" });
    const response = await api.get("/api/cloud-v1/identity", jwt);
    expect(response.status).toBe(403);
    expect((await response.json() as { code: string }).code).toBe("unknownIdentity");
  });

  test("mismatched X-Bokli-Actor-Id is 403 identityChanged", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
    const response = await api.get("/api/cloud-v1/identity", jwt, { "X-Bokli-Actor-Id": "999" });
    expect(response.status).toBe(403);
    expect((await response.json() as { code: string }).code).toBe("identityChanged");
  });

  test("matching X-Bokli-Actor-Id is accepted", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
    const response = await api.get("/api/cloud-v1/identity", jwt, { "X-Bokli-Actor-Id": "1" });
    expect(response.status).toBe(200);
  });
});

describe("health route", () => {
  test("requires the configured health service token", async () => {
    const appJwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
    const response = await api.get("/api/health", appJwt);
    expect(response.status).toBe(403);
  });

  test("service token with matching common_name and empty sub passes", async () => {
    const jwt = await signTestJwt(keys, {
      commonName: HEALTH_SERVICE_ID,
      sub: "",
      type: "app",
    });
    const response = await api.get("/api/health", jwt);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; version: string };
    expect(body.status).toBe("ok");
    expect(body.version).toBe("test");
  });
});

describe("routing", () => {
  test("unknown /api route is 404", async () => {
    const jwt = await signTestJwt(keys, { email: OPERATOR_EMAIL });
    const response = await api.get("/api/cloud-v1/nope", jwt);
    expect(response.status).toBe(404);
  });
});
