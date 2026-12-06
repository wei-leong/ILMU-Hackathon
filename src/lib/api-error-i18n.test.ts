import { describe, expect, it } from "vitest";
import {
  API_ERROR_STATUS,
  type ApiErrorCode,
  cloudOperations,
  operationRecordKey,
} from "./cloud-contract";
import { API_ERROR_CODE_TO_KEY, dictionary, t, translateApiError } from "./i18n";

const ALL_CODES = Object.keys(API_ERROR_STATUS) as ApiErrorCode[];

describe("error code catalog", () => {
  it("covers every error code with a status, i18n key, and bilingual entry", () => {
    for (const code of ALL_CODES) {
      expect(Number.isInteger(API_ERROR_STATUS[code])).toBe(true);
      expect(API_ERROR_CODE_TO_KEY[code]).toMatch(/^error\./);
      expect(dictionary[API_ERROR_CODE_TO_KEY[code]].zh.length).toBeGreaterThan(0);
      expect(dictionary[API_ERROR_CODE_TO_KEY[code]].en.length).toBeGreaterThan(0);
    }
  });

  it("includes the AI error codes with the specified statuses", () => {
    expect(API_ERROR_STATUS.aiNotConfigured).toBe(503);
    expect(API_ERROR_STATUS.aiUnavailable).toBe(503);
    expect(API_ERROR_STATUS.aiParseFailed).toBe(422);
    expect(API_ERROR_STATUS.aiInvalidInput).toBe(400);
  });

  it("defines the six mutation contracts", () => {
    expect(Object.keys(cloudOperations)).toEqual([
      "sheet.save",
      "sheet.delete",
      "expense.add",
      "expense.delete",
      "month.close",
      "month.reopen",
    ]);
    expect(cloudOperations["month.reopen"].path).toBe("/api/cloud-v1/close/reopen");
  });
});

describe("operationRecordKey", () => {
  it("keys sheet and month operations by their record", () => {
    expect(operationRecordKey("sheet.save", { date: "2026-12-06", costLines: [] })).toBe(
      "sheet 2026-12-06",
    );
    expect(
      operationRecordKey("month.close", {
        month: "2026-11",
        cashOnHandSen: null,
        tngOnHandSen: null,
      }),
    ).toBe("month 2026-11");
    expect(operationRecordKey("month.reopen", { month: "2026-11", reason: "fix typo" })).toBe(
      "month 2026-11",
    );
  });

  it("returns null for list-style operations", () => {
    expect(operationRecordKey("expense.add", { month: "2026-11", type: "rental", amountSen: 1 })).toBeNull();
    expect(operationRecordKey("expense.delete", { ids: [1] })).toBeNull();
  });
});

describe("t", () => {
  it("translates known keys in both languages", () => {
    expect(t("nav.dailySheet", "zh")).toBe("日记账");
    expect(t("nav.dailySheet", "en")).toBe("Daily Sheet");
  });

  it("falls back to the key itself when unknown", () => {
    expect(t("missing.key", "zh")).toBe("missing.key");
  });
});

describe("translateApiError", () => {
  it("translates a known code", () => {
    expect(translateApiError({ code: "monthClosed" }, "zh")).toContain("月结");
    expect(translateApiError({ code: "monthClosed" }, "en")).toContain("closed");
  });

  it("translates AI codes", () => {
    expect(translateApiError({ code: "aiNotConfigured" }, "en")).toContain("ILMU");
    expect(translateApiError({ code: "aiParseFailed" }, "zh")).toContain("解析");
  });

  it("falls back to saveError for unknown payloads", () => {
    expect(translateApiError(null, "zh")).toBe("无法保存，请检查输入后重试。");
    expect(translateApiError({ code: "madeUpCode" }, "en")).toBe("Could not save. Check your input and retry.");
  });
});
