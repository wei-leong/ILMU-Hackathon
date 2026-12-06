"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { MonthSelectorDropdown } from "@/components/MonthSelectorDropdown";
import { save } from "@/lib/cloud-client";
import type { CloseResponse } from "@/lib/cloud-contract";
import { formatKlTimestamp } from "@/lib/datetime";
import { translateApiError, useI18n } from "@/lib/i18n";
import { formatMyr, sanitizeMoneyInput, tryParseSen } from "@/lib/money";

export interface ReconciliationGatingResult {
  cashOnHandSen: bigint | null;
  tngOnHandSen: bigint | null;
  actualCountedSen: bigint | null;
  varianceSen: bigint | null;
  isBalanced: boolean;
  canClose: boolean;
  validationError: "invalidAmount" | "emptyMonth" | "varianceNoteRequired" | null;
}

export function computeReconciliationGating(params: {
  cashInput: string;
  tngInput: string;
  expectedNetSen: bigint;
  closeNote: string;
  hasSheetsInMonth: boolean;
  confirmEmpty: boolean;
}): ReconciliationGatingResult {
  const cashOnHandSen = params.cashInput.trim() === "" ? 0n : tryParseSen(params.cashInput);
  const tngOnHandSen = params.tngInput.trim() === "" ? 0n : tryParseSen(params.tngInput);
  const hasParseError = cashOnHandSen === null || tngOnHandSen === null;

  const actualCountedSen = !hasParseError ? cashOnHandSen + tngOnHandSen : null;
  const varianceSen = actualCountedSen !== null ? actualCountedSen - params.expectedNetSen : null;
  const isBalanced = varianceSen !== null && varianceSen === 0n;

  let validationError: ReconciliationGatingResult["validationError"] = null;
  if (hasParseError) {
    validationError = "invalidAmount";
  } else if (!params.hasSheetsInMonth && !params.confirmEmpty) {
    validationError = "emptyMonth";
  } else if (!isBalanced && !params.closeNote.trim()) {
    validationError = "varianceNoteRequired";
  }

  return {
    cashOnHandSen,
    tngOnHandSen,
    actualCountedSen,
    varianceSen,
    isBalanced,
    canClose: validationError === null,
    validationError,
  };
}

interface MonthCloseViewProps extends CloseResponse {
  onRefresh: () => void;
}

export function MonthCloseView({
  activeMonth,
  monthOptions,
  financials,
  closeRecord,
  hasSheetsInMonth,
  userRole,
  onRefresh,
}: MonthCloseViewProps) {
  const router = useRouter();
  const { lang, tr } = useI18n();

  const isClosed = Boolean(closeRecord && !closeRecord.reopenedAt);
  const isReopened = Boolean(closeRecord && closeRecord.reopenedAt);

  const [cashInput, setCashInput] = useState("");
  const [tngInput, setTngInput] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const gating = computeReconciliationGating({
    cashInput,
    tngInput,
    expectedNetSen: BigInt(financials.netSen),
    closeNote,
    hasSheetsInMonth,
    confirmEmpty,
  });

  async function handleCloseMonth(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || isClosed) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (gating.validationError === "invalidAmount") {
      setErrorMessage(tr("error.invalidAmount"));
      return;
    }
    if (gating.validationError === "emptyMonth") {
      setErrorMessage(tr("close.confirmEmpty"));
      return;
    }
    if (gating.validationError === "varianceNoteRequired") {
      setErrorMessage(tr("error.varianceNoteRequired"));
      return;
    }

    setSubmitting(true);
    const reply = await save("month.close", {
      month: activeMonth,
      cashOnHandSen: Number(gating.cashOnHandSen!),
      tngOnHandSen: Number(gating.tngOnHandSen!),
      note: closeNote.trim() || null,
      confirmEmpty,
    });
    setSubmitting(false);

    if (!reply.saved) {
      setErrorMessage(translateApiError(reply.error, lang));
      return;
    }
    setSuccessMessage(tr("sheet.saved"));
    onRefresh();
  }

  async function handleReopenMonth() {
    if (reopening || !isClosed || userRole !== "Admin") return;
    if (!reopenReason.trim()) {
      setErrorMessage(tr("error.reopenReasonRequired"));
      return;
    }
    setReopening(true);
    setErrorMessage(null);
    const reply = await save("month.reopen", {
      month: activeMonth,
      reason: reopenReason.trim(),
    });
    setReopening(false);
    if (!reply.saved) {
      setErrorMessage(translateApiError(reply.error, lang));
      return;
    }
    setShowReopenModal(false);
    setReopenReason("");
    setSuccessMessage(tr("status.reopened"));
    onRefresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 bg-card border border-line rounded-2xl p-3.5 shadow-sm">
        <h1 className="text-lg font-extrabold text-ink-primary">{tr("close.title")}</h1>
        <MonthSelectorDropdown
          activeMonth={activeMonth}
          options={monthOptions}
          onSelect={(m) => router.push(`/close?month=${encodeURIComponent(m)}`)}
        />
      </div>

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

      {/* Financial Summary */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-2.5 shadow-sm tabular-nums">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink-primary">{tr("close.financials")}</h2>
          <span
            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
              isClosed
                ? "bg-brand-light text-brand-dark"
                : isReopened
                  ? "bg-cost-light text-cost"
                  : "bg-tng-light text-tng"
            }`}
          >
            {isClosed
              ? tr("close.monthStatusClosed")
              : isReopened
                ? tr("close.monthStatusReopened")
                : tr("close.monthStatusOpen")}
          </span>
        </div>

        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-ink-muted">{tr("dash.revenue")}</span>
            <span className="font-bold text-ink-primary">{formatMyr(financials.revenueSen)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">{tr("dash.dailyCosts")}</span>
            <span className="font-bold text-cost">-{formatMyr(financials.dailyCostSen)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">{tr("dash.grossProfit")}</span>
            <span className="font-bold text-ink-primary">{formatMyr(financials.grossSen)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">{tr("dash.operating")}</span>
            <span className="font-bold text-ink-secondary">-{formatMyr(financials.operatingSen)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-line">
            <span className="font-bold text-ink-primary">{tr("dash.netProfit")}</span>
            <span
              className={`text-lg font-extrabold ${
                financials.netSen >= 0 ? "text-profit" : "text-loss"
              }`}
            >
              {formatMyr(financials.netSen)}
            </span>
          </div>
        </div>
      </section>

      {isClosed && closeRecord ? (
        /* Frozen Closed Month Snapshot View */
        <section className="bg-card border border-brand/30 rounded-2xl p-4 space-y-3 shadow-sm tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-brand-dark">🔒 {tr("close.monthStatusClosed")}</span>
            <span className="text-xs text-ink-muted">
              {tr("close.closedAt")}: {formatKlTimestamp(closeRecord.closedAt)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-sm">
            <div className="p-3 rounded-xl bg-cash-light/50 border border-line">
              <div className="text-xs font-semibold text-cash">{tr("close.cashOnHand")}</div>
              <div className="font-extrabold text-ink-primary">
                {formatMyr(closeRecord.cashOnHandSen ?? 0)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-tng-light/50 border border-line">
              <div className="text-xs font-semibold text-tng">{tr("close.tngOnHand")}</div>
              <div className="font-extrabold text-ink-primary">
                {formatMyr(closeRecord.tngOnHandSen ?? 0)}
              </div>
            </div>
          </div>

          {closeRecord.note && (
            <div className="p-3 rounded-xl bg-canvas border border-line text-xs text-ink-secondary">
              <span className="font-bold">{tr("close.note")}:</span> {closeRecord.note}
            </div>
          )}

          {userRole === "Admin" ? (
            <button
              type="button"
              onClick={() => setShowReopenModal(true)}
              className="w-full min-h-[48px] rounded-xl border border-cost text-cost hover:bg-cost-light font-bold text-sm btn-wave"
            >
              {tr("close.reopen")}
            </button>
          ) : (
            <p className="text-xs text-ink-muted">{tr("close.reopenAdminOnly")}</p>
          )}
        </section>
      ) : (
        /* Open / Reopened Reconciliation & Close Form */
        <form onSubmit={handleCloseMonth} className="bg-card border border-line rounded-2xl p-4 space-y-3.5 shadow-sm">
          {isReopened && closeRecord?.reopenReason && (
            <div className="p-3 rounded-xl bg-cost-light text-cost text-xs font-bold">
              {tr("close.reopenReason")}: {closeRecord.reopenReason}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-cash">{tr("close.cashOnHand")}</span>
              <div className="flex items-center rounded-xl border border-line-strong bg-cash-light/40 px-3 min-h-[48px]">
                <span className="text-sm font-bold text-cash mr-2">RM</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cashInput}
                  onChange={(e) => setCashInput(sanitizeMoneyInput(e.target.value))}
                  placeholder="0.00"
                  aria-label={tr("close.cashOnHand")}
                  className="w-full bg-transparent text-lg font-extrabold text-ink-primary tabular-nums focus:outline-none"
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-tng">{tr("close.tngOnHand")}</span>
              <div className="flex items-center rounded-xl border border-line-strong bg-tng-light/40 px-3 min-h-[48px]">
                <span className="text-sm font-bold text-tng mr-2">RM</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={tngInput}
                  onChange={(e) => setTngInput(sanitizeMoneyInput(e.target.value))}
                  placeholder="0.00"
                  aria-label={tr("close.tngOnHand")}
                  className="w-full bg-transparent text-lg font-extrabold text-ink-primary tabular-nums focus:outline-none"
                />
              </div>
            </label>
          </div>

          {/* Live Reconciliation Preview */}
          <div className="p-3.5 rounded-xl bg-canvas border border-line space-y-1 text-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-ink-muted">{tr("close.actual")}</span>
              <span className="font-bold text-ink-primary">
                {gating.actualCountedSen !== null ? formatMyr(gating.actualCountedSen) : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">{tr("close.expected")}</span>
              <span className="font-bold text-ink-primary">{formatMyr(financials.netSen)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-line">
              <span className="font-bold text-ink-secondary">{tr("close.variance")}</span>
              <span className={`font-extrabold ${gating.isBalanced ? "text-profit" : "text-cost"}`}>
                {gating.varianceSen !== null ? formatMyr(gating.varianceSen) : "—"}
              </span>
            </div>
          </div>

          {!gating.isBalanced && (
            <div className="p-3 rounded-xl bg-cost-light border border-cost/30 text-cost text-xs font-bold">
              ⚠️ {tr("close.varianceWarning")}
            </div>
          )}

          <input
            type="text"
            value={closeNote}
            onChange={(e) => setCloseNote(e.target.value)}
            placeholder={tr("close.note")}
            aria-label={tr("close.note")}
            className="w-full min-h-[48px] rounded-xl border border-line-strong px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand/40"
          />

          {!hasSheetsInMonth && (
            <label className="flex items-center gap-2.5 text-sm font-semibold text-cost cursor-pointer">
              <input
                type="checkbox"
                checked={confirmEmpty}
                onChange={(e) => setConfirmEmpty(e.target.checked)}
                className="w-5 h-5 accent-brand rounded"
              />
              <span>{tr("close.confirmEmpty")}</span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-extrabold text-sm btn-wave disabled:opacity-50"
          >
            {submitting ? tr("common.loading") : tr("close.submit")}
          </button>
        </form>
      )}

      {/* Admin Reopen Modal */}
      {showReopenModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          onClick={(e) => {
            if (e.target === e.currentTarget && !reopening) setShowReopenModal(false);
          }}
        >
          <div className="w-full max-w-sm bg-card rounded-2xl p-5 shadow-xl border border-line space-y-4">
            <h3 className="text-base font-bold text-ink-primary">{tr("close.reopen")}</h3>
            <input
              type="text"
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder={tr("close.reopenReason")}
              aria-label={tr("close.reopenReason")}
              className="w-full min-h-[48px] rounded-xl border border-line-strong px-3 text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand/40"
            />
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={reopening}
                onClick={() => setShowReopenModal(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-line font-semibold text-sm text-ink-secondary"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                disabled={reopening || reopenReason.trim() === ""}
                onClick={handleReopenMonth}
                className="flex-1 min-h-[48px] rounded-xl bg-cost text-white font-bold text-sm btn-wave disabled:opacity-50"
              >
                {reopening ? tr("common.loading") : tr("close.reopenSubmit")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
