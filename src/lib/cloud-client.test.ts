import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiParseEntry, getDemoRole, resetCloudIdentityCache, save, setDemoRole } from "./cloud-client";

function installFakeBrowser() {
  const store = new Map<string, string>();
  const session = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    sessionStorage: {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => {
        session.set(k, v);
      },
      removeItem: (k: string) => {
        session.delete(k);
      },
    },
  });
  vi.stubGlobal("location", { origin: "https://bokli.test" });
  return store;
}

describe("cloud-client", () => {
  beforeEach(() => {
    resetCloudIdentityCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reuses the stored Idempotency-Key when saving identical input after an unknown outcome", async () => {
    const storage = installFakeBrowser();
    const seenKeys: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/cloud-v1/identity")) {
        return Response.json({ id: 1, role: "Operator" });
      }
      if (url.includes("/api/cloud-v1/operations/status")) {
        return Response.json({
          saved: true,
          status: 200,
          result: { expense: { id: 4, amountSen: 5000 }, merged: false, alreadySaved: true },
        });
      }
      const req = input as Request;
      const key = req.headers.get("Idempotency-Key");
      if (key) seenKeys.push(key);
      throw new Error("dropped connection");
    });

    // First attempt: identity OK, write drops, status also drops -> outcomeUnknown, key retained in storage.
    let firstAttempt = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/cloud-v1/identity")) return Response.json({ id: 1, role: "Operator" });
      if (firstAttempt && url.includes("/operations/status")) {
        firstAttempt = false;
        throw new Error("still offline");
      }
      return fetchMock(input);
    });

    const inputPayload = { month: "2026-06", type: "rental" as const, amountSen: 5000, note: null };
    const first = await save("expense.add", inputPayload);
    expect(first.saved).toBe(false);
    if (!first.saved) expect(first.error.code).toBe("outcomeUnknown");
    expect(storage.get("bokli.pendingSaves")).toBeTruthy();

    // Second attempt with identical input resolves via operations/status without posting twice!
    const second = await save("expense.add", inputPayload);
    expect(second.saved).toBe(true);
    expect(seenKeys).toHaveLength(1);
    expect(storage.get("bokli.pendingSaves")).toBeUndefined();
  });

  it("calls POST /api/ai/parse-entry with X-Bokli-Api-Generation and X-Bokli-Actor-Id", async () => {
    installFakeBrowser();
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/cloud-v1/identity")) return Response.json({ id: 1, role: "Operator" });
      const headers = new Headers(init?.headers);
      expect(headers.get("X-Bokli-Api-Generation")).toBe("cloud-v1");
      expect(headers.get("X-Bokli-Actor-Id")).toBe("1");
      return Response.json({
        cashSen: 21000,
        tngSen: null,
        costLines: [{ category: "restock", amountSen: 4500, note: "ayam" }],
        expenses: [],
        unparsedNotes: [],
        model: "ILMU-GLM-5.3-Flash",
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const res = await aiParseEntry({ text: "beli ayam 45, sales pagi 210" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.cashSen).toBe(21000);
      expect(res.data.costLines).toHaveLength(1);
    }
  });

  it("persists selected demo role in sessionStorage and sends X-Bokli-Demo-Role", async () => {
    installFakeBrowser();
    expect(getDemoRole()).toBe("Operator");
    setDemoRole("Admin");
    expect(getDemoRole()).toBe("Admin");

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("X-Bokli-Demo-Role")).toBe("Admin");
      return Response.json({ id: 2, role: "Admin", demoMode: true });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const res = await aiParseEntry({ text: "beli ais 8" });
    expect(res.ok).toBe(true);
  });
});
