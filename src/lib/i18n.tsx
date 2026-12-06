"use client";

/**
 * Bilingual zh/en dictionary + ApiErrorCode translation.
 * zh (Chinese) is the primary language; en is a full toggle.
 */

import React, { createContext, useContext, useEffect, useState } from "react";
import type { ApiErrorCode } from "./cloud-contract";

export type Lang = "zh" | "en";

export const API_ERROR_CODE_TO_KEY: Record<ApiErrorCode, string> = {
  invalidConfiguration: "error.invalidConfiguration",
  invalidIdentity: "error.invalidIdentity",
  identityUnavailable: "error.identityUnavailable",
  unknownIdentity: "error.unknownIdentity",
  identityChanged: "error.identityChanged",
  forbidden: "error.forbidden",
  notFound: "error.notFound",
  mutationNotSupported: "error.mutationNotSupported",
  invalidQuery: "error.invalidQuery",
  invalidRecord: "error.invalidRecord",
  readUnavailable: "error.readUnavailable",
  outcomeUnknown: "error.outcomeUnknown",
  maintenance: "error.maintenance",
  saveError: "error.saveError",
  invalidAmount: "error.invalidAmount",
  futureDate: "error.futureDate",
  otherNoteRequired: "error.otherNoteRequired",
  varianceNoteRequired: "error.varianceNoteRequired",
  reopenReasonRequired: "error.reopenReasonRequired",
  monthClosed: "error.monthClosed",
  sheetChanged: "error.sheetChanged",
  closeChanged: "error.closeChanged",
  operationConflict: "error.operationConflict",
  moneyRange: "error.moneyRange",
  aiNotConfigured: "error.aiNotConfigured",
  aiUnavailable: "error.aiUnavailable",
  aiParseFailed: "error.aiParseFailed",
  aiInvalidInput: "error.aiInvalidInput",
};

type Dictionary = Record<string, { zh: string; en: string }>;

export const dictionary: Dictionary = {
  // Shell & navigation
  "app.title": { zh: "🥦 Bokli 簿里", en: "🥦 Bokli 簿里" },
  "app.signOut": { zh: "退出", en: "Sign Out" },
  "app.confirmSignOut": {
    zh: "确定要退出登录吗？",
    en: "Sign out of Bokli?",
  },
  "nav.overview": { zh: "总览", en: "Overview" },
  "nav.dailySheet": { zh: "日记账", en: "Daily Sheet" },
  "nav.expenses": { zh: "月开销", en: "Expenses" },
  "nav.close": { zh: "月结", en: "Close" },

  // Daily Sheet
  "sheet.title": { zh: "日记账", en: "Daily Sheet" },
  "sheet.today": { zh: "今天", en: "Today" },
  "sheet.prevDay": { zh: "前一天", en: "Previous day" },
  "sheet.nextDay": { zh: "后一天", en: "Next day" },
  "sheet.locked": {
    zh: "此月份已月结，账目只读。",
    en: "This month is closed. Records are read-only.",
  },
  "sheet.cashRevenue": { zh: "现金收入", en: "Cash Revenue" },
  "sheet.tngRevenue": { zh: "TnG 收入", en: "TnG Revenue" },
  "sheet.totalRevenue": { zh: "总收入", en: "Total Revenue" },
  "sheet.dailyCosts": { zh: "当日成本", en: "Daily Costs" },
  "sheet.addCostLine": { zh: "添加成本项", en: "Add Cost Line" },
  "sheet.grossProfit": { zh: "当日毛利", en: "Daily Gross Profit" },
  "sheet.undoChanges": { zh: "撤销修改", en: "Undo Changes" },
  "sheet.save": { zh: "保存日记账", en: "Save Daily Sheet" },
  "sheet.confirmSave": {
    zh: "保存今天的日记账？",
    en: "Save this Daily Sheet?",
  },
  "sheet.delete": { zh: "删除日记账", en: "Delete Daily Sheet" },
  "sheet.confirmDelete": {
    zh: "确定删除这天的日记账？此操作不可恢复。",
    en: "Delete this Daily Sheet? This cannot be undone.",
  },
  "sheet.saved": { zh: "已保存 ✓", en: "Saved ✓" },
  "sheet.category": { zh: "类别", en: "Category" },
  "sheet.amount": { zh: "金额", en: "Amount" },
  "sheet.note": { zh: "备注", en: "Note" },
  "sheet.noteRequiredForOther": {
    zh: "「其他」必须填写备注",
    en: "Note is required for Other",
  },
  "sheet.savedHint": { zh: "已保存的账目", en: "Saved records" },

  // AI Quick Note
  "ai.barTitle": { zh: "✨ AI 速记 / Quick Note (Malay · Manglish · 中文)", en: "✨ AI Quick Note (Malay · Manglish · 中文)" },
  "ai.placeholder": {
    zh: "例如：beli ayam 45 ringgit, ais 8, sales pagi 210, tng 85",
    en: "e.g. beli ayam 45 ringgit, ais 8, sales pagi 210, tng 85",
  },
  "ai.parse": { zh: "解析", en: "Parse" },
  "ai.parsing": { zh: "解析中…", en: "Parsing…" },
  "ai.preview": { zh: "解析结果预览", en: "Parsed preview" },
  "ai.addToDraft": { zh: "加入草稿", en: "Add to Draft" },
  "ai.clear": { zh: "清除", en: "Clear" },
  "ai.parseWithIlmu": { zh: "用 ILMU AI 解析", en: "Parse with ILMU AI" },

  // Overview
  "dash.title": { zh: "总览", en: "Overview" },
  "dash.revenue": { zh: "收入", en: "Revenue" },
  "dash.dailyCosts": { zh: "当日成本", en: "Daily Costs" },
  "dash.grossProfit": { zh: "毛利", en: "Gross Profit" },
  "dash.operating": { zh: "月开销", en: "Operating Expenses" },
  "dash.netProfit": { zh: "净利", en: "Net Profit" },
  "dash.cashTngSplit": { zh: "现金 / TnG 占比", en: "Cash / TnG Split" },
  "dash.costDonut": { zh: "成本类别分布", en: "Cost Category Breakdown" },
  "dash.trend": { zh: "每日走势", en: "Daily Trend" },
  "dash.trendRevenue": { zh: "每日收入", en: "Daily Revenue" },
  "dash.trendCost": { zh: "每日成本", en: "Daily Cost" },

  // Expenses
  "exp.title": { zh: "月开销", en: "Operating Expenses" },
  "exp.quickAdd": { zh: "快速添加", en: "Quick Add" },
  "exp.type": { zh: "类型", en: "Type" },
  "exp.amount": { zh: "金额", en: "Amount" },
  "exp.note": { zh: "备注", en: "Note" },
  "exp.add": { zh: "添加", en: "Add" },
  "exp.delete": { zh: "删除所选", en: "Delete Selected" },
  "exp.confirmDelete": {
    zh: "确定删除所选的月开销记录？",
    en: "Delete the selected Operating Expenses?",
  },
  "exp.summary": { zh: "月份财务摘要", en: "Month Financial Summary" },
  "exp.unconfirmed": {
    zh: "检测到未确认的保存，正在核对…",
    en: "Unconfirmed save detected, checking…",
  },
  "exp.selectedCount": { zh: "已选 {n} 项", en: "{n} selected" },

  // Month Close
  "close.title": { zh: "月结", en: "Month Close" },
  "close.financials": { zh: "实时财务摘要", en: "Live Financial Summary" },
  "close.cashOnHand": { zh: "现金盘点", en: "Cash on Hand" },
  "close.tngOnHand": { zh: "TnG 盘点", en: "TnG on Hand" },
  "close.actual": { zh: "实际盘点", en: "Actual Counted" },
  "close.expected": { zh: "预期净利", en: "Expected Net Profit" },
  "close.variance": { zh: "差异", en: "Variance" },
  "close.varianceWarning": {
    zh: "盘点与净利不一致，需填写差异说明。",
    en: "Counted amounts differ from Net Profit. A variance note is required.",
  },
  "close.confirmEmpty": {
    zh: "本月没有任何日记账，仍要月结？",
    en: "This month has no Daily Sheets. Close anyway?",
  },
  "close.note": { zh: "差异说明", en: "Variance note" },
  "close.submit": { zh: "确认月结", en: "Close Month" },
  "close.confirm": {
    zh: "月结后本月账目将锁定，确定继续？",
    en: "Closing locks this month's records. Continue?",
  },
  "close.closedAt": { zh: "月结时间", en: "Closed at" },
  "close.reopen": { zh: "重新开启月份", en: "Reopen Month" },
  "close.reopenReason": { zh: "重开原因", en: "Reopen reason" },
  "close.reopenSubmit": { zh: "确认重开", en: "Reopen" },
  "close.reopenAdminOnly": {
    zh: "只有管理员可以重开已月结的月份。",
    en: "Only an Admin can reopen a closed month.",
  },
  "close.monthStatusOpen": { zh: "开放", en: "Open" },
  "close.monthStatusClosed": { zh: "已月结", en: "Closed" },
  "close.monthStatusReopened": { zh: "已重开", en: "Reopened" },

  // Statuses
  "status.open": { zh: "开放", en: "Open" },
  "status.closed": { zh: "已月结", en: "Closed" },
  "status.reopened": { zh: "已重开", en: "Reopened" },
  "status.balanced": { zh: "盘点平衡", en: "Balanced" },
  "status.unbalanced": { zh: "盘点有差异", en: "Variance" },

  // Shared
  "common.loading": { zh: "加载中…", en: "Loading…" },
  "common.retry": { zh: "重试", en: "Retry" },
  "common.cancel": { zh: "取消", en: "Cancel" },
  "common.confirm": { zh: "确认", en: "Confirm" },
  "common.save": { zh: "保存", en: "Save" },
  "common.delete": { zh: "删除", en: "Delete" },
  "common.close": { zh: "关闭", en: "Close" },
  "common.saveFailed": { zh: "保存失败", en: "Save failed" },
  "common.month": { zh: "月份", en: "Month" },
  "common.noData": { zh: "暂无数据", en: "No data yet" },
  "common.offline": {
    zh: "网络不可用，保存将自动重试。",
    en: "Offline — saves will retry automatically.",
  },

  // Error codes
  "error.invalidConfiguration": {
    zh: "服务器配置无效，请联系管理员。",
    en: "Server configuration is invalid. Contact the administrator.",
  },
  "error.invalidIdentity": {
    zh: "登录凭证无效，请重新登录。",
    en: "Sign-in credential is invalid. Please sign in again.",
  },
  "error.identityUnavailable": {
    zh: "身份服务暂时不可用，请稍后再试。",
    en: "Identity service is temporarily unavailable. Try again later.",
  },
  "error.unknownIdentity": {
    zh: "此账号未获授权使用 Bokli。",
    en: "This account is not authorized to use Bokli.",
  },
  "error.identityChanged": {
    zh: "登录身份已变更，请刷新页面。",
    en: "Your signed-in identity changed. Refresh the page.",
  },
  "error.forbidden": {
    zh: "没有权限执行此操作。",
    en: "You do not have permission to do this.",
  },
  "error.notFound": {
    zh: "找不到该记录。",
    en: "Record not found.",
  },
  "error.mutationNotSupported": {
    zh: "不支持此操作。",
    en: "This operation is not supported.",
  },
  "error.invalidQuery": {
    zh: "请求参数无效。",
    en: "Invalid request parameters.",
  },
  "error.invalidRecord": {
    zh: "记录数据无效。",
    en: "Invalid record data.",
  },
  "error.readUnavailable": {
    zh: "读取服务暂时不可用，请稍后再试。",
    en: "Reads are temporarily unavailable. Try again later.",
  },
  "error.outcomeUnknown": {
    zh: "保存结果未知，正在核对…",
    en: "Save outcome unknown — verifying…",
  },
  "error.maintenance": {
    zh: "系统维护中，请稍后再试。",
    en: "Bokli is under maintenance. Try again later.",
  },
  "error.saveError": {
    zh: "无法保存，请检查输入后重试。",
    en: "Could not save. Check your input and retry.",
  },
  "error.invalidAmount": {
    zh: "金额无效（超出范围或格式错误）。",
    en: "Invalid amount (out of range or malformed).",
  },
  "error.futureDate": {
    zh: "不能填写未来日期。",
    en: "Future dates are not allowed.",
  },
  "error.otherNoteRequired": {
    zh: "「其他」类别需要填写备注。",
    en: "A note is required for the Other category.",
  },
  "error.varianceNoteRequired": {
    zh: "盘点有差异时必须填写说明。",
    en: "A variance note is required when counts differ.",
  },
  "error.reopenReasonRequired": {
    zh: "重开月份必须填写原因。",
    en: "A reopen reason is required.",
  },
  "error.monthClosed": {
    zh: "此月份已月结，无法修改。",
    en: "This month is closed and cannot be edited.",
  },
  "error.sheetChanged": {
    zh: "账目已被他人更新，请刷新后重试。",
    en: "This sheet was changed elsewhere. Refresh and retry.",
  },
  "error.closeChanged": {
    zh: "月结数据在提交时发生变化，请重试。",
    en: "Month figures changed while closing. Retry.",
  },
  "error.operationConflict": {
    zh: "操作冲突，请刷新后重试。",
    en: "Operation conflict. Refresh and retry.",
  },
  "error.moneyRange": {
    zh: "金额超出可处理范围。",
    en: "Amount is outside the supported range.",
  },
  "error.aiNotConfigured": {
    zh: "AI 速记尚未配置（缺少 ILMU API 密钥）。",
    en: "AI Quick Note is not configured (missing ILMU API key).",
  },
  "error.aiUnavailable": {
    zh: "AI 服务暂时不可用，请稍后再试。",
    en: "AI service is temporarily unavailable. Try again later.",
  },
  "error.aiParseFailed": {
    zh: "AI 无法解析这段速记，请换一种写法。",
    en: "AI could not parse this note. Try rephrasing it.",
  },
  "error.aiInvalidInput": {
    zh: "AI 输入无效（文字过长或为空）。",
    en: "Invalid AI input (text empty or too long).",
  },
};

export function t(key: string, lang: Lang): string {
  const entry = dictionary[key];
  if (!entry) return key;
  return entry[lang];
}

export interface ApiErrorLike {
  code?: string;
  error?: string;
}

/** Translate an API error payload into a bilingual user-facing message. */
export function translateApiError(
  payload: ApiErrorLike | null | undefined,
  lang: Lang,
): string {
  if (!payload || typeof payload.code !== "string") {
    return t("error.saveError", lang);
  }
  const key = API_ERROR_CODE_TO_KEY[payload.code as ApiErrorCode];
  if (!key) return t("error.saveError", lang);
  return t(key, lang);
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  tr: (key: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "zh",
  setLang: () => undefined,
  tr: (key) => t(key, "zh"),
});

const LANG_STORAGE_KEY = "bokli.lang";

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("zh");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === "zh" || saved === "en") setLangState(saved);
    } catch {
      // Ignore storage access failures.
    }
  }, []);

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage access failures.
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  };

  const tr = (key: string) => t(key, lang);

  return (
    <I18nContext.Provider value={{ lang, setLang, tr }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
