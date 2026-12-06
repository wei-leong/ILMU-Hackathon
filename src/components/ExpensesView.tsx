"use client";

import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { MonthSelectorDropdown } from "@/components/MonthSelectorDropdown";
import { checkUnconfirmed, save } from "@/lib/cloud-client";
import type { ExpensesResponse, WireOperatingExpense } from "@/lib/cloud-contract";
import { translateApiError, useI18n } from "@/lib/i18n";
import { formatMyr, parseSen, sanitizeMoneyInput } from "@/lib/money";
import {
  OPERATING_EXPENSE_LABELS,
  OPERATING_EXPENSE_TYPES,
  type OperatingExpenseType,
} from "@/lib/vocab";

export interface MergedExpenseItem {
  key: string;
  type: OperatingExpenseType;
  note: string | null;
  amountSen: number;
  ids: number[];
}

export function mergeOperatingExpenses(items: readonly WireOperatingExpense[]): MergedExpenseItem[] {
  const merged: MergedExpenseItem[] = [];
  for (const item of items) {
    const normNote = (item.note ?? "").trim();
    const existing = merged.find((m) => m.type === item.type && (m.note ?? "").trim() === normNote);
    if (existing) {
      existing.amountSen += item.amountSen;
      existing.ids.push(item.id);
    } else {
      merged.push({
        key: `${item.type}_${normNote}_${item.id}`,
        type: item.type,
        note: normNote || null,
        amountSen: item.amountSen,
        ids: [item.id],
      });
    }
  }
  return merged;
}

export type ExpenseDraftField = "amount" | "note";

export function resolveExpenseDraftAfterAdd(
  touchedDuringAdd: ReadonlySet<ExpenseDraftField>,
): { clearAmount: boolean; clearNote: boolean } {
  return {
    clearAmount: !touchedDuringAdd.has("amount"),
    clearNote: !touchedDuringAdd.has("note"),
  };
}

interface ExpensesViewProps extends ExpensesResponse {
  onRefresh: () => void;
}

export function ExpensesView({
  activeMonth,
  monthOptions,
  expenses,
  summary,
  isClosed,
  onRefresh,
}: ExpensesViewProps) {
  const router = useRouter();
  const { lang, tr } = useI18n();

  const [expenseType, setExpenseType] = useState<OperatingExpenseType>("rental");
  const [amountInput, setAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  const touchedDuringAdd = useRef<Set<ExpenseDraftField> | null>(null);

  const mergedExpenses = useMemo(() => mergeOperatingExpenses(expenses), [expenses]);

  // Check for unconfirmed expense.add saves left over from a page reload
  useEffect(() => {
    let active = true;
    checkUnconfirmed("expense.add").then((result) => {
      if (!active) return;
      if (result.saved.length > 0) {
        setRecoveryNotice(`${tr("sheet.saved")} (${result.saved.length})`);
        result.shown();
        onRefresh();
      } else if (result.notSaved.length > 0) {
        setRecoveryNotice(tr("error.outcomeUnknown"));
        result.shown();
      }
    });
    return () => {
      active = false;
    };
  }, [onRefresh, tr]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (adding || isClosed) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    let amountSen: number;
    try {
      amountSen = Number(parseSen(amountInput));
    } catch {
      setErrorMessage(tr("error.invalidAmount"));
      return;
    }

    const trimmedNote = noteInput.trim() || null;
    if (expenseType === "other" && !trimmedNote) {
      setErrorMessage(tr("error.otherNoteRequired"));
      return;
    }

    setAdding(true);
    touchedDuringAdd.current = new Set();

    const reply = await save("expense.add", {
      month: activeMonth,
      type: expenseType,
      amountSen,
      note: trimmedNote,
    });

    const touched = touchedDuringAdd.current ?? new Set<ExpenseDraftField>();
    touchedDuringAdd.current = null;
    setAdding(false);

    if (!reply.saved) {
      setErrorMessage(translateApiError(reply.error, lang));
      return;
    }

    const resolution = resolveExpenseDraftAfterAdd(touched);
    if (resolution.clearAmount) setAmountInput("");
    if (resolution.clearNote) setNoteInput("");
    setSuccessMessage(tr("sheet.saved"));
    onRefresh();
  }

  function toggleSelection(ids: number[]) {
    setSelectedIds((prev) => {
      const allSelected = ids.every((id) => prev.includes(id));
      if (allSelected) return prev.filter((id) => !ids.includes(id));
      return [...new Set([...prev, ...ids])];
    });
  }

  async function handleBulkDelete() {
    if (deleting || selectedIds.length === 0 || isClosed) return;
    setDeleting(true);
    setErrorMessage(null);
    const reply = await save("expense.delete", { ids: selectedIds });
    setDeleting(false);
    setConfirmDelete(false);
    if (!reply.saved) {
      setErrorMessage(translateApiError(reply.error, lang));
      return;
    }
    setSelectedIds([]);
    setSuccessMessage(`${tr("common.delete")} (${reply.result.deleted})`);
    onRefresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 bg-card border border-line rounded-2xl p-3.5 shadow-sm">
        <h1 className="text-lg font-extrabold text-ink-primary">{tr("exp.title")}</h1>
        <MonthSelectorDropdown
          activeMonth={activeMonth}
          options={monthOptions}
          onSelect={(m) => router.push(`/expenses?month=${encodeURIComponent(m)}`)}
        />
      </div>

      {isClosed && (
        <div role="status" className="p-3.5 rounded-xl bg-cost-light border border-cost/30 text-cost text-sm font-bold">
          🔒 {tr("sheet.locked")}
        </div>
      )}

      {recoveryNotice && (
        <div role="status" className="p-3 rounded-xl bg-tng-light border border-tng/30 text-tng text-xs font-bold">
          {recoveryNotice}
        </div>
      )}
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

      {/* Month Financial Summary */}
      <section aria-label="Month Financial Summary" className="bg-card border border-line rounded-2xl p-4 shadow-sm">
        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
          <div>
            <div className="text-[11px] font-semibold text-ink-muted">{tr("dash.grossProfit")}</div>
            <div className="text-sm font-extrabold text-ink-primary">{formatMyr(summary.grossSen)}</div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-cost">{tr("dash.operating")}</div>
            <div className="text-sm font-extrabold text-cost">{formatMyr(summary.operatingSen)}</div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-ink-muted">{tr("dash.netProfit")}</div>
            <div className={`text-sm font-extrabold ${summary.netSen >= 0 ? "text-profit" : "text-loss"}`}>
              {formatMyr(summary.netSen)}
            </div>
          </div>
        </div>
      </section>

      {/* Quick Add Expense Form */}
      {!isClosed && (
        <form onSubmit={handleAdd} className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
          <h2 className="text-sm font-bold text-ink-primary">{tr("exp.quickAdd")}</h2>

          <div className="grid grid-cols-4 gap-1.5">
            {OPERATING_EXPENSE_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setExpenseType(type)}
                className={`min-h-[44px] rounded-xl text-xs font-bold border btn-wave ${
                  expenseType === type
                    ? "bg-brand text-white border-brand"
                    : "bg-subtle text-ink-secondary border-line"
                }`}
              >
                {OPERATING_EXPENSE_LABELS[type][lang]}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center rounded-xl border border-line-strong px-3 min-h-[48px]">
              <span className="text-sm font-bold text-ink-muted mr-2">RM</span>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => {
                  touchedDuringAdd.current?.add("amount");
                  setAmountInput(sanitizeMoneyInput(e.target.value));
                }}
                placeholder="0.00"
                aria-label={tr("exp.amount")}
                className="w-full text-base font-extrabold text-ink-primary tabular-nums focus:outline-none"
              />
            </div>

            <input
              type="text"
              value={noteInput}
              onChange={(e) => {
                touchedDuringAdd.current?.add("note");
                setNoteInput(e.target.value);
              }}
              placeholder={expenseType === "other" ? tr("sheet.noteRequiredForOther") : tr("exp.note")}
              aria-label={tr("exp.note")}
              className="min-h-[48px] rounded-xl border border-line-strong px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>

          <button
            type="submit"
            disabled={adding || amountInput.trim() === ""}
            className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-sm btn-wave disabled:opacity-50"
          >
            {adding ? tr("common.loading") : tr("exp.add")}
          </button>
        </form>
      )}

      {/* Expense List */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink-primary">{tr("exp.title")}</h2>
          {!isClosed && selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-[40px] px-3 rounded-lg bg-loss text-white text-xs font-bold btn-wave"
            >
              {tr("exp.delete")} ({selectedIds.length})
            </button>
          )}
        </div>

        {mergedExpenses.length === 0 ? (
          <p className="text-sm text-ink-muted py-2">{tr("common.noData")}</p>
        ) : (
          <div className="divide-y divide-line">
            {mergedExpenses.map((item) => {
              const checked = item.ids.every((id) => selectedIds.includes(id));
              return (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-3 min-h-[48px] cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {!isClosed && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelection(item.ids)}
                        className="w-5 h-5 accent-brand rounded"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-ink-primary">
                        {OPERATING_EXPENSE_LABELS[item.type][lang]}
                      </div>
                      {item.note && (
                        <div className="text-xs text-ink-muted truncate">{item.note}</div>
                      )}
                    </div>
                  </div>
                  <span className="text-base font-extrabold text-ink-primary tabular-nums shrink-0">
                    {formatMyr(item.amountSen)}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* Bulk Delete Confirm Modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setConfirmDelete(false);
          }}
        >
          <div className="w-full max-w-sm bg-card rounded-2xl p-5 shadow-xl border border-line space-y-4">
            <h3 className="text-base font-bold text-loss">{tr("exp.confirmDelete")}</h3>
            <p className="text-sm text-ink-secondary">
              {tr("exp.selectedCount").replace("{n}", String(selectedIds.length))}
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-line font-semibold text-sm text-ink-secondary"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleBulkDelete}
                className="flex-1 min-h-[48px] rounded-xl bg-loss text-white font-bold text-sm btn-wave"
              >
                {deleting ? tr("common.loading") : tr("common.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
