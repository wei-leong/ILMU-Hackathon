"use client";

import React, { useState } from "react";
import { aiParseEntry } from "@/lib/cloud-client";
import type { AiParseEntryResponse } from "@/lib/cloud-contract";
import { translateApiError, useI18n } from "@/lib/i18n";
import { formatMyr } from "@/lib/money";
import { COST_CATEGORY_LABELS } from "@/lib/vocab";

interface AiQuickNoteBarProps {
  date: string;
  disabled?: boolean;
  onApply: (parsed: AiParseEntryResponse) => void;
}

const SAMPLE_PROMPTS = [
  "beli ayam 45 ringgit, ais 8, sales pagi 210",
  "cash 320 tng 145.50 tong gas 28 minyak 10",
];

export function AiQuickNoteBar({ date, disabled = false, onApply }: AiQuickNoteBarProps) {
  const { lang, tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<AiParseEntryResponse | null>(null);

  if (disabled) return null;

  async function handleParse() {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setPreview(null);
    const res = await aiParseEntry({ text: trimmed, context: "daily-sheet", defaultDate: date });
    setLoading(false);
    if (!res.ok) {
      setError(translateApiError(res.error, lang));
      return;
    }
    setPreview(res.data);
  }

  function handleApply() {
    if (!preview) return;
    onApply(preview);
    setPreview(null);
    setText("");
    setOpen(false);
  }

  return (
    <section
      aria-label="AI Quick Note"
      className="bg-card border border-brand/25 rounded-2xl overflow-hidden shadow-sm"
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left bg-brand-light/40 hover:bg-brand-light/70 transition-colors btn-wave"
      >
        <span className="text-sm font-bold text-brand-dark">{tr("ai.barTitle")}</span>
        <span className="text-xs font-bold text-brand">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="p-3.5 space-y-3 border-t border-line">
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_PROMPTS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setText(sample);
                  setError(null);
                }}
                className="text-xs px-2.5 py-1.5 rounded-full bg-subtle hover:bg-line text-ink-secondary font-medium transition-colors"
              >
                “{sample}”
              </button>
            ))}
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder={tr("ai.placeholder")}
            className="w-full rounded-xl border border-line-strong bg-card px-3 py-2.5 text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/40"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || text.trim().length === 0}
              onClick={handleParse}
              className="flex-1 min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-sm btn-wave disabled:opacity-50"
            >
              {loading ? tr("ai.parsing") : tr("ai.parseWithIlmu")}
            </button>
            {(text || preview) && (
              <button
                type="button"
                onClick={() => {
                  setText("");
                  setPreview(null);
                  setError(null);
                }}
                className="min-h-[48px] px-4 rounded-xl border border-line hover:bg-subtle text-ink-secondary font-semibold text-sm"
              >
                {tr("ai.clear")}
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-loss-light border border-loss-border text-loss text-xs font-semibold"
            >
              {error}
            </div>
          )}

          {preview && (
            <div className="p-3.5 rounded-xl bg-canvas border border-line space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink-secondary uppercase tracking-wide">
                  {tr("ai.preview")}
                </span>
                <span className="text-[11px] font-semibold text-ink-muted">{preview.model}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {preview.cashSen !== null && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cash-light text-cash text-xs font-bold tabular-nums">
                    {tr("sheet.cashRevenue")}: {formatMyr(preview.cashSen)}
                  </span>
                )}
                {preview.tngSen !== null && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-tng-light text-tng text-xs font-bold tabular-nums">
                    {tr("sheet.tngRevenue")}: {formatMyr(preview.tngSen)}
                  </span>
                )}
                {preview.costLines.map((line, i) => (
                  <span
                    key={`${line.category}-${i}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cost-light text-cost text-xs font-bold tabular-nums"
                  >
                    {COST_CATEGORY_LABELS[line.category][lang]}
                    {line.note ? ` (${line.note})` : ""}: {formatMyr(line.amountSen)}
                  </span>
                ))}
              </div>

              <button
                type="button"
                onClick={handleApply}
                className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-sm btn-wave"
              >
                {tr("ai.addToDraft")}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
