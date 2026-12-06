"use client";

import React, { useState } from "react";
import { daysInMonth, formatKlDate, formatMonthLabel } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { nextMonth, previousMonth } from "@/lib/months";

interface CalendarPopoverProps {
  selectedDate: string;
  todayKl: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}

export function CalendarPopover({ selectedDate, todayKl, onSelect, onClose }: CalendarPopoverProps) {
  const { lang } = useI18n();
  const [viewMonth, setViewMonth] = useState(selectedDate.slice(0, 7));
  const todayMonth = todayKl.slice(0, 7);

  const [year, month] = viewMonth.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(year!, month! - 1, 1)).getUTCDay();
  const totalDays = daysInMonth(viewMonth);
  const weekdays = lang === "zh" ? ["日", "一", "二", "三", "四", "五", "六"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];

  const canNextMonth = viewMonth < todayMonth;

  return (
    <div
      role="dialog"
      aria-label="Calendar"
      className="absolute left-0 right-0 top-14 z-40 bg-card border border-line rounded-2xl shadow-lg p-3.5"
    >
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setViewMonth(previousMonth(viewMonth))}
          className="min-h-[44px] min-w-[44px] rounded-lg border border-line hover:bg-subtle font-bold text-ink-secondary"
          aria-label="Previous month"
        >
          ‹
        </button>
        <span className="font-bold text-sm text-ink-primary">{formatMonthLabel(viewMonth, lang)}</span>
        <button
          type="button"
          disabled={!canNextMonth}
          onClick={() => canNextMonth && setViewMonth(nextMonth(viewMonth))}
          className="min-h-[44px] min-w-[44px] rounded-lg border border-line hover:bg-subtle font-bold text-ink-secondary disabled:opacity-35"
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-muted mb-1">
        {weekdays.map((day) => (
          <div key={day} className="py-1">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (day === null) return <div key={`blank-${idx}`} />;
          const iso = formatKlDate(year!, month!, day);
          const isFuture = iso > todayKl;
          const isSelected = iso === selectedDate;
          const isToday = iso === todayKl;
          return (
            <button
              key={iso}
              type="button"
              disabled={isFuture}
              onClick={() => {
                onSelect(iso);
                onClose();
              }}
              className={`min-h-[40px] rounded-lg text-sm font-semibold tabular-nums transition-colors ${
                isSelected
                  ? "bg-brand text-white font-bold"
                  : isToday
                    ? "bg-brand-light text-brand-dark border border-brand/30"
                    : "hover:bg-subtle text-ink-primary"
              } disabled:opacity-30 disabled:cursor-not-allowed`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
