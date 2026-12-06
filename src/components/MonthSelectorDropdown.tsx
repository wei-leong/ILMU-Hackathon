"use client";

import React from "react";
import type { MonthStatus } from "@/lib/cloud-contract";
import { formatMonthLabel } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";

export interface MonthOptionItem {
  month: string;
  status?: MonthStatus;
}

interface MonthSelectorDropdownProps {
  activeMonth: string;
  options: readonly (string | MonthOptionItem)[];
  onSelect: (month: string) => void;
}

export function MonthSelectorDropdown({ activeMonth, options, onSelect }: MonthSelectorDropdownProps) {
  const { lang, tr } = useI18n();
  const normalized: MonthOptionItem[] = options.map((opt) =>
    typeof opt === "string" ? { month: opt } : opt,
  );

  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-ink-secondary">
      <span>{tr("common.month")}</span>
      <select
        aria-label={tr("common.month")}
        value={activeMonth}
        onChange={(e) => onSelect(e.target.value)}
        className="min-h-[44px] rounded-xl border border-line-strong bg-card px-3 py-2 text-sm font-bold text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand/40"
      >
        {normalized.map((opt) => {
          const statusSuffix =
            opt.status === "closed"
              ? ` · ${tr("status.closed")}`
              : opt.status === "reopened"
                ? ` · ${tr("status.reopened")}`
                : "";
          return (
            <option key={opt.month} value={opt.month}>
              {formatMonthLabel(opt.month, lang)}
              {statusSuffix}
            </option>
          );
        })}
      </select>
    </label>
  );
}
