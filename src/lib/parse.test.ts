import { describe, expect, it } from "vitest";
import { BodyTooLargeError, checkQueryParams, JsonBodyError, parseJsonBody, parsePositiveId } from "./parse";

function request(body: unknown, headers: Record<string, string> = {}): Request {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://bokli.test/api/x", {
    method: "POST",
    body: text,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("parseJsonBody", () => {
  it("parses a small JSON object", async () => {
    await expect(parseJsonBody(request({ a: 1 }))).resolves.toEqual({ a: 1 });
  });

  it("rejects malformed JSON with JsonBodyError", async () => {
    await expect(parseJsonBody(request("{oops"))).rejects.toBeInstanceOf(JsonBodyError);
  });

  it("rejects bodies over 64 KiB with BodyTooLargeError", async () => {
    const big = "x".repeat(64 * 1024 + 1);
    await expect(parseJsonBody(request(big))).rejects.toBeInstanceOf(BodyTooLargeError);
  });
});

describe("parsePositiveId", () => {
  it("accepts positive integers within range", () => {
    expect(parsePositiveId(1)).toBe(1);
    expect(parsePositiveId(42)).toBe(42);
    expect(parsePositiveId("123")).toBe(123);
  });

  it("rejects zero, negatives, floats, and junk", () => {
    expect(parsePositiveId(0)).toBeNull();
    expect(parsePositiveId(-1)).toBeNull();
    expect(parsePositiveId(1.5)).toBeNull();
    expect(parsePositiveId("0")).toBeNull();
    expect(parsePositiveId("abc")).toBeNull();
    expect(parsePositiveId(null)).toBeNull();
    expect(parsePositiveId("12345678901")).toBeNull();
  });
});

describe("checkQueryParams", () => {
  it("parses allowed single-valued params", () => {
    const url = new URL("https://bokli.test/api/x?date=2026-12-06");
    expect(checkQueryParams(url, ["date"])).toEqual({
      valid: true,
      params: { date: "2026-12-06" },
    });
  });

  it("rejects unknown keys", () => {
    const url = new URL("https://bokli.test/api/x?bogus=1");
    expect(checkQueryParams(url, ["date"]).valid).toBe(false);
  });

  it("rejects duplicate keys", () => {
    const url = new URL("https://bokli.test/api/x?date=a&date=b");
    expect(checkQueryParams(url, ["date"]).valid).toBe(false);
  });

  it("rejects keys longer than 10 characters", () => {
    const url = new URL("https://bokli.test/api/x?verylongkey=1");
    expect(checkQueryParams(url, ["verylongkey"]).valid).toBe(false);
  });

  it("accepts an empty query string", () => {
    const url = new URL("https://bokli.test/api/x");
    expect(checkQueryParams(url, ["date"])).toEqual({ valid: true, params: {} });
  });
});
