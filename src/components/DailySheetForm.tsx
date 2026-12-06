"use client";

import React, { useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AiQuickNoteBar } from "@/components/AiQuickNoteBar";
import { CalendarPopover } from "@/components/CalendarPopover";
import {
  consolidateCostLinesForSave,
  createNewCostLine,
  draftReducer,
  findMissingOtherNoteIndex,
  getCostLineKey,
  isDraftModified,
  mergeCostLines,
  newDraft,
  senToDecimalStr,
  type CostLineItem,
} from "@/components/daily-sheet-draft";
import { save } from "@/lib/cloud-client";
import type { AiParseEntryResponse } from "@/lib/cloud-contract";
import { addKlDays, formatDateLabel } from "@/lib/datetime";
import { translateApiError, useI18n } from "@/lib/i18n";
import { formatMyr, sanitizeMoneyInput, tryParseSen } from "@/lib/money";
import { COST_CATEGORIES, COST_CATEGORY_LABELS, type CostCategory } from "@/lib/vocab";

export interface DailySheetFormProps {
  onRefresh: () => void;
  date: string;
  todayKl: string;
  isClosed: boolean;
  initialCashSen: number;
  initialTngSen: number;
  initialCostLines: CostLineItem[];
  savedSheet: { id: number; updatedAt: string } | null;
}

const QUICK_ADD_RM = [10, 20, 50, 100] as const;

export function applyAiParsedToDraft(
  current: { cashInput: string; tngInput: string; costLines: CostLineItem[] },
  parsed: AiParseEntryResponse,
): { cashInput: string; tngInput: string; costLines: CostLineItem[] } {
  const existingCash = current.cashInput.trim() ? Number(tryParseSen(current.cashInput) ?? 0n) : 0;
  const existingTng = current.tngInput.trim() ? Number(tryParseSen(current.tngInput) ?? 0n) : 0;

  const nextCash = parsed.cashSen !== null ? senToDecimalStr(existingCash + parsed.cashSen) : current.cashInput;
  const nextTng = parsed.tngSen !== null ? senToDecimalStr(existingTng + parsed.tngSen) : current.tngInput;

  const addedLines: CostLineItem[] = parsed.costLines.map((l, idx) => ({
    clientId: `ai-${Date.now()}-${idx}`,
    category: l.category,
    amountSen: l.amountSen,
    amountInput: senToDecimalStr(l.amountSen),
    note: l.note ?? "",
    ids: [],
  }));

  return {
    cashInput: nextCash,
    tngInput: nextTng,
    costLines: mergeCostLines([...current.costLines, ...addedLines]),
  };
}

export function DailySheetForm({
  onRefresh,
  date,
  todayKl,
  isClosed,
  initialCashSen,
  initialTngSen,
  initialCostLines,
  savedSheet: initialSavedSheet,
}: DailySheetFormProps) {
  const router = useRouter();
  const { lang, tr } = useI18n();

  const [draft, dispatch] = useReducer(draftReducer, null, () =>
    newDraft(date, {
      cashInput: senToDecimalStr(initialCashSen),
      tngInput: senToDecimalStr(initialTngSen),
      costLines: mergeCostLines(initialCostLines),
    }),
  );

  const [savedSheet, setSavedSheet] = useState(initialSavedSheet);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [showDeleteSheetModal, setShowDeleteSheetModal] = useState(false);
  const [deletingSheet, setDeletingSheet] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [noteErrorIndex, setNoteErrorIndex] = useState<number | null>(null);
  const [amountErrorIndex, setAmountErrorIndex] = useState<number | null>(null);

  const mutationInFlight = useRef<"save" | "delete" | null>(null);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync updated baseline when background refresh lands
  useEffect(() => {
    setSavedSheet(initialSavedSheet);
    dispatch({
      type: "loaded",
      date,
      snapshot: {
        cashInput: senToDecimalStr(initialCashSen),
        tngInput: senToDecimalStr(initialTngSen),
        costLines: mergeCostLines(initialCostLines),
      },
    });
  }, [date, initialCashSen, initialTngSen, initialCostLines, initialSavedSheet]);

  useEffect(() => {
    return () => {
      if (successTimer.current) clearTimeout(successTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!showSaveConfirm && !showDeleteSheetModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSaveConfirm(false);
        if (!deletingSheet) setShowDeleteSheetModal(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSaveConfirm, showDeleteSheetModal, deletingSheet]);

  function flashSuccess(msg: string) {
    if (successTimer.current) clearTimeout(successTimer.current);
    setSuccessMessage(msg);
    successTimer.current = setTimeout(() => setSuccessMessage(null), 3500);
  }

  function navigateToDate(targetDate: string) {
    const clamped = targetDate > todayKl ? todayKl : targetDate;
    router.push(clamped === todayKl ? "/" : `/?date=${clamped}`);
  }

  const cashSen = draft.cashInput.trim() === "" ? 0 : Number(tryParseSen(draft.cashInput) ?? -1);
  const tngSen = draft.tngInput.trim() === "" ? 0 : Number(tryParseSen(draft.tngInput) ?? -1);
  const cashInvalid = cashSen < 0;
  const tngInvalid = tngSen < 0;
  const totalRevenueSen = (cashInvalid ? 0 : cashSen) + (tngInvalid ? 0 : tngSen);
  const totalCostSen = draft.costLines.reduce((acc, line) => acc + Math.max(0, line.amountSen), 0);
  const grossProfitSen = totalRevenueSen - totalCostSen;
  const modified = isDraftModified(draft);

  function handleAddCostLine(category: CostCategory = "restock") {
    if (isClosed) return;
    setErrorMessage(null);
    setNoteErrorIndex(null);
    setAmountErrorIndex(null);
    const { lines, expandedIndex: nextIdx } = createNewCostLine(draft.costLines, category);
    dispatch({ type: "edited", field: "costLines", lines });
    setExpandedIndex(nextIdx);
  }

  function updateCostLine(index: number, patch: Partial<CostLineItem>) {
    dispatch({
      type: "edited",
      field: "costLines",
      lines: (prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  }

  function removeCostLine(index: number) {
    dispatch({
      type: "edited",
      field: "costLines",
      lines: (prev) => prev.filter((_, i) => i !== index),
    });
    setExpandedIndex(null);
  }

  function handleApplyAi(parsed: AiParseEntryResponse) {
    const updated = applyAiParsedToDraft(
      { cashInput: draft.cashInput, tngInput: draft.tngInput, costLines: draft.costLines },
      parsed,
    );
    dispatch({ type: "edited", field: "cash", value: updated.cashInput });
    dispatch({ type: "edited", field: "tng", value: updated.tngInput });
    dispatch({ type: "edited", field: "costLines", lines: updated.costLines });
    setErrorMessage(null);
  }

  function validateBeforeSave(): boolean {
    setErrorMessage(null);
    setNoteErrorIndex(null);
    setAmountErrorIndex(null);
    if (cashInvalid || tngInvalid) {
      setErrorMessage(tr("error.invalidAmount"));
      return false;
    }
    const { lines: consolidated, amountErrorIndex: badAmt } = consolidateCostLinesForSave(draft.costLines);
    dispatch({ type: "tidied", costLines: consolidated });
    if (badAmt !== null) {
      setAmountErrorIndex(badAmt);
      setExpandedIndex(badAmt);
      setErrorMessage(tr("error.invalidAmount"));
      return false;
    }
    const badNote = findMissingOtherNoteIndex(consolidated);
    if (badNote !== -1) {
      setNoteErrorIndex(badNote);
      setExpandedIndex(badNote);
      setErrorMessage(tr("error.otherNoteRequired"));
      return false;
    }
    return true;
  }

  async function confirmAndSave() {
    if (mutationInFlight.current !== null || isClosed) return;
    setShowSaveConfirm(false);
    if (!validateBeforeSave()) return;

    const { lines: consolidated } = consolidateCostLinesForSave(draft.costLines);
    mutationInFlight.current = "save";
    setSaving(true);
    dispatch({ type: "saveStarted" });

    const reply = await save("sheet.save", {
      date,
      cashSen: Math.max(0, cashSen),
      tngSen: Math.max(0, tngSen),
      costLines: consolidated.map((l) => ({
        amountSen: l.amountSen,
        category: l.category,
        note: l.note?.trim() || null,
      })),
    });

    mutationInFlight.current = null;
    setSaving(false);

    if (!reply.saved) {
      dispatch({ type: "saveEnded" });
      setErrorMessage(translateApiError(reply.error, lang));
      return;
    }

    const res = reply.result;
    setSavedSheet({ id: res.sheet.id, updatedAt: res.sheet.updatedAt });
    dispatch({
      type: "saved",
      date,
      snapshot: {
        cashInput: senToDecimalStr(res.sheet.cashSen),
        tngInput: senToDecimalStr(res.sheet.tngSen),
        costLines: mergeCostLines(res.costLines),
      },
    });
    setExpandedIndex(null);
    flashSuccess(tr("sheet.saved"));
    onRefresh();
  }

  async function confirmDeleteSheet() {
    if (!savedSheet || mutationInFlight.current !== null || isClosed) return;
    mutationInFlight.current = "delete";
    setDeletingSheet(true);
    setErrorMessage(null);

    const reply = await save("sheet.delete", {
      date,
      id: savedSheet.id,
      updatedAt: savedSheet.updatedAt,
    });

    mutationInFlight.current = null;
    setDeletingSheet(false);
    setShowDeleteSheetModal(false);

    if (!reply.saved) {
      setErrorMessage(translateApiError(reply.error, lang));
      onRefresh();
      return;
    }

    setSavedSheet(null);
    dispatch({ type: "deleted", date });
    flashSuccess(tr("common.delete"));
    onRefresh();
  }

  return (
    <div className="space-y-4">
      {/* Date Navigation Bar */}
      <div className="relative flex items-center gap-2 bg-card border border-line rounded-2xl p-2 shadow-sm">
        <button
          type="button"
          onClick={() => navigateToDate(addKlDays(date, -1))}
          aria-label={tr("sheet.prevDay")}
          className="min-h-[48px] min-w-[48px] rounded-xl border border-line hover:bg-subtle btn-wave font-bold text-lg text-ink-secondary"
        >
          ‹
        </button>

        <button
          type="button"
          onClick={() => setCalendarOpen((v) => !v)}
          className="flex-1 min-h-[48px] rounded-xl hover:bg-subtle btn-wave flex flex-col items-center justify-center px-2"
        >
          <span className="text-sm font-extrabold text-ink-primary">{formatDateLabel(date, lang)}</span>
          <span className="text-xs font-semibold text-ink-muted tabular-nums">{date}</span>
        </button>

        <button
          type="button"
          disabled={date >= todayKl}
          onClick={() => navigateToDate(addKlDays(date, 1))}
          aria-label={tr("sheet.nextDay")}
          className="min-h-[48px] min-w-[48px] rounded-xl border border-line hover:bg-subtle btn-wave font-bold text-lg text-ink-secondary disabled:opacity-35"
        >
          ›
        </button>

        {date !== todayKl && (
          <button
            type="button"
            onClick={() => navigateToDate(todayKl)}
            className="min-h-[48px] px-3 rounded-xl bg-brand-light text-brand-dark font-bold text-xs btn-wave"
          >
            {tr("sheet.today")}
          </button>
        )}

        {calendarOpen && (
          <CalendarPopover
            selectedDate={date}
            todayKl={todayKl}
            onSelect={navigateToDate}
            onClose={() => setCalendarOpen(false)}
          />
        )}
      </div>

      {/* Closed Month Banner */}
      {isClosed && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-cost-light border border-cost/30 text-cost text-sm font-bold"
        >
          🔒 {tr("sheet.locked")}
        </div>
      )}

      {/* Feedback Banners */}
      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-loss-light border border-loss-border text-loss text-sm font-bold">
          {errorMessage}
        </div>
      )}
      {successMessage && (
        <div role="status" className="p-3.5 rounded-xl bg-profit-light border border-profit-border text-profit text-sm font-bold">
          {successMessage}
        </div>
      )}

      {/* YTL ILMU AI Quick Note Bar */}
      <AiQuickNoteBar date={date} disabled={isClosed} onApply={handleApplyAi} />

      {/* Revenue Card */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-ink-primary">{tr("sheet.totalRevenue")}</h2>
          <span className="text-lg font-extrabold text-ink-primary tabular-nums">
            {formatMyr(totalRevenueSen)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-cash">{tr("sheet.cashRevenue")}</span>
            <div className="flex items-center rounded-xl border border-line-strong bg-cash-light/40 focus-within:ring-2 focus-within:ring-cash/40 px-3 min-h-[48px]">
              <span className="text-sm font-bold text-cash mr-2">RM</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={isClosed}
                value={draft.cashInput}
                onChange={(e) =>
                  dispatch({ type: "edited", field: "cash", value: sanitizeMoneyInput(e.target.value) })
                }
                placeholder="0.00"
                aria-label={tr("sheet.cashRevenue")}
                className="w-full bg-transparent text-lg font-extrabold text-ink-primary tabular-nums focus:outline-none disabled:opacity-60"
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-tng">{tr("sheet.tngRevenue")}</span>
            <div className="flex items-center rounded-xl border border-line-strong bg-tng-light/40 focus-within:ring-2 focus-within:ring-tng/40 px-3 min-h-[48px]">
              <span className="text-sm font-bold text-tng mr-2">RM</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={isClosed}
                value={draft.tngInput}
                onChange={(e) =>
                  dispatch({ type: "edited", field: "tng", value: sanitizeMoneyInput(e.target.value) })
                }
                placeholder="0.00"
                aria-label={tr("sheet.tngRevenue")}
                className="w-full bg-transparent text-lg font-extrabold text-ink-primary tabular-nums focus:outline-none disabled:opacity-60"
              />
            </div>
          </label>
        </div>
      </section>

      {/* Daily Costs Card */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-ink-primary">{tr("sheet.dailyCosts")}</h2>
          <span className="text-lg font-extrabold text-cost tabular-nums">
            {formatMyr(totalCostSen)}
          </span>
        </div>

        {/* One-tap Quick Category Chips for hawker rush-hour entry */}
        {!isClosed && (
          <div className="flex flex-wrap gap-1.5">
            {COST_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleAddCostLine(cat)}
                className="min-h-[40px] px-3 rounded-full bg-subtle hover:bg-cost-light hover:text-cost border border-line text-xs font-bold text-ink-secondary btn-wave transition-colors"
              >
                + {COST_CATEGORY_LABELS[cat][lang]}
              </button>
            ))}
          </div>
        )}

        {draft.costLines.length === 0 ? (
          <p className="text-sm text-ink-muted py-2">{tr("common.noData")}</p>
        ) : (
          <div className="space-y-2.5">
            {draft.costLines.map((line, index) => {
              const isExpanded = expandedIndex === index;
              const hasErr = noteErrorIndex === index || amountErrorIndex === index;
              return (
                <div
                  key={getCostLineKey(line, index)}
                  className={`rounded-xl border ${
                    hasErr ? "border-loss bg-loss-light/30" : "border-line bg-canvas/50"
                  } overflow-hidden`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedIndex(isExpanded ? null : index)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2.5 py-0.5 rounded-full bg-cost-light text-cost text-xs font-bold shrink-0">
                        {COST_CATEGORY_LABELS[line.category][lang]}
                      </span>
                      {line.note && (
                        <span className="text-xs text-ink-secondary truncate">{line.note}</span>
                      )}
                    </div>
                    <span className="text-base font-extrabold text-cost tabular-nums shrink-0">
                      {formatMyr(Math.max(0, line.amountSen))}
                    </span>
                  </button>

                  {isExpanded && !isClosed && (
                    <div className="p-3.5 pt-2 border-t border-line bg-card space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {COST_CATEGORIES.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => updateCostLine(index, { category: cat })}
                            className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border ${
                              line.category === cat
                                ? "bg-cost text-white border-cost"
                                : "bg-subtle text-ink-secondary border-line"
                            }`}
                          >
                            {COST_CATEGORY_LABELS[cat][lang]}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center rounded-xl border border-line-strong px-3 min-h-[48px]">
                          <span className="text-sm font-bold text-cost mr-2">RM</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={line.amountInput ?? senToDecimalStr(line.amountSen)}
                            onChange={(e) => {
                              const cleaned = sanitizeMoneyInput(e.target.value);
                              const parsed = cleaned === "" ? 0n : tryParseSen(cleaned);
                              updateCostLine(index, {
                                amountInput: cleaned,
                                amountSen: parsed !== null ? Number(parsed) : 0,
                              });
                            }}
                            placeholder="0.00"
                            aria-label={tr("sheet.amount")}
                            className="w-full text-base font-extrabold text-ink-primary tabular-nums focus:outline-none"
                          />
                        </div>

                        {/* Quick-increment chips */}
                        <div className="flex gap-1.5">
                          {QUICK_ADD_RM.map((rm) => (
                            <button
                              key={rm}
                              type="button"
                              onClick={() => {
                                const nextSen = Math.max(0, line.amountSen) + rm * 100;
                                updateCostLine(index, {
                                  amountSen: nextSen,
                                  amountInput: senToDecimalStr(nextSen),
                                });
                              }}
                              className="flex-1 min-h-[36px] rounded-lg bg-subtle hover:bg-cost-light text-ink-secondary hover:text-cost text-xs font-bold tabular-nums"
                            >
                              +RM{rm}
                            </button>
                          ))}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={line.note ?? ""}
                        onChange={(e) => updateCostLine(index, { note: e.target.value })}
                        placeholder={
                          line.category === "other" ? tr("sheet.noteRequiredForOther") : tr("sheet.note")
                        }
                        aria-label={tr("sheet.note")}
                        className="w-full min-h-[44px] rounded-xl border border-line-strong px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand/40"
                      />

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeCostLine(index)}
                          className="min-h-[40px] px-3 rounded-lg text-loss hover:bg-loss-light text-xs font-bold"
                        >
                          {tr("common.delete")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Gross Profit Summary & Actions */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-ink-secondary">{tr("sheet.grossProfit")}</span>
          <span
            className={`text-xl font-extrabold tabular-nums ${
              grossProfitSen >= 0 ? "text-profit" : "text-loss"
            }`}
          >
            {formatMyr(grossProfitSen)}
          </span>
        </div>

        {!isClosed && (
          <div className="flex gap-2.5">
            {modified && (
              <button
                type="button"
                disabled={saving}
                onClick={() => dispatch({ type: "reverted" })}
                className="min-h-[48px] px-4 rounded-xl border border-line hover:bg-subtle text-ink-secondary font-bold text-sm btn-wave"
              >
                {tr("sheet.undoChanges")}
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (validateBeforeSave()) setShowSaveConfirm(true);
              }}
              className="flex-1 min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-extrabold text-sm btn-wave disabled:opacity-50"
            >
              {saving ? tr("common.loading") : tr("sheet.save")}
            </button>
          </div>
        )}

        {!isClosed && savedSheet && (
          <button
            type="button"
            disabled={deletingSheet || saving}
            onClick={() => setShowDeleteSheetModal(true)}
            className="w-full min-h-[44px] rounded-xl border border-loss-border text-loss hover:bg-loss-light text-xs font-bold btn-wave"
          >
            {tr("sheet.delete")}
          </button>
        )}
      </section>

      {/* Save Confirmation Modal */}
      {showSaveConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSaveConfirm(false);
          }}
        >
          <div className="w-full max-w-sm bg-card rounded-2xl p-5 shadow-xl border border-line space-y-4">
            <h3 className="text-base font-bold text-ink-primary">{tr("sheet.confirmSave")}</h3>
            <div className="text-sm space-y-1 text-ink-secondary tabular-nums">
              <div className="flex justify-between">
                <span>{tr("sheet.totalRevenue")}</span>
                <span className="font-bold text-ink-primary">{formatMyr(totalRevenueSen)}</span>
              </div>
              <div className="flex justify-between">
                <span>{tr("sheet.dailyCosts")}</span>
                <span className="font-bold text-cost">{formatMyr(totalCostSen)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-line">
                <span>{tr("sheet.grossProfit")}</span>
                <span className={`font-extrabold ${grossProfitSen >= 0 ? "text-profit" : "text-loss"}`}>
                  {formatMyr(grossProfitSen)}
                </span>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowSaveConfirm(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-line hover:bg-subtle font-semibold text-sm text-ink-secondary"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmAndSave}
                className="flex-1 min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-sm btn-wave"
              >
                {tr("common.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Daily Sheet Modal */}
      {showDeleteSheetModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingSheet) setShowDeleteSheetModal(false);
          }}
        >
          <div className="w-full max-w-sm bg-card rounded-2xl p-5 shadow-xl border border-line space-y-4">
            <h3 className="text-base font-bold text-loss">{tr("sheet.delete")}</h3>
            <p className="text-sm text-ink-secondary">{tr("sheet.confirmDelete")}</p>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={deletingSheet}
                onClick={() => setShowDeleteSheetModal(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-line hover:bg-subtle font-semibold text-sm text-ink-secondary"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                disabled={deletingSheet}
                onClick={confirmDeleteSheet}
                className="flex-1 min-h-[48px] rounded-xl bg-loss hover:bg-loss/90 text-white font-bold text-sm btn-wave"
              >
                {deletingSheet ? tr("common.loading") : tr("common.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
