"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { MonthSelectorDropdown } from "@/components/MonthSelectorDropdown";
import type { DashboardResponse } from "@/lib/cloud-contract";
import { formatMonthLabel } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { formatMyr } from "@/lib/money";
import { COST_CATEGORIES, COST_CATEGORY_LABELS, type CostCategory } from "@/lib/vocab";

const CATEGORY_COLORS: Record<CostCategory, string> = {
  restock: "#d97706",
  gas: "#ea580c",
  transport: "#2563eb",
  "wages-daily": "#7c3aed",
  maintenance: "#0d9488",
  other: "#64748b",
};

export function buildCostSlices<T extends { amountSen: number }>(
  entries: readonly T[],
): Array<T & { start: number; end: number }> {
  const positive = entries.filter((e) => e.amountSen > 0);
  const totalSen = positive.reduce((sum, e) => sum + e.amountSen, 0);
  if (totalSen <= 0) return [];
  let running = 0;
  return positive.map((entry, idx) => {
    const start = running / totalSen;
    running += entry.amountSen;
    const end = idx === positive.length - 1 ? 1 : running / totalSen;
    return { ...entry, start, end };
  });
}

/**
 * Compute SVG donut path. For a single-category 100% slice (delta >= 1),
 * emits two closed half-arcs so SVG never drops a zero-distance arc.
 */
export function getDonutSlice(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  rawStartPct: number,
  rawEndPct: number,
): { d: string } {
  const startPct = Math.round(rawStartPct * 10000) / 10000;
  const endPct = Math.round(rawEndPct * 10000) / 10000;
  const delta = Math.round((endPct - startPct) * 10000) / 10000;

  if (delta >= 1) {
    const xMid = cx.toFixed(4);
    const yTopO = (cy - rOuter).toFixed(4);
    const yBotO = (cy + rOuter).toFixed(4);
    const yTopI = (cy - rInner).toFixed(4);
    const yBotI = (cy + rInner).toFixed(4);
    return {
      d: `M ${xMid} ${yTopO} A ${rOuter} ${rOuter} 0 1 1 ${xMid} ${yBotO} A ${rOuter} ${rOuter} 0 1 1 ${xMid} ${yTopO} Z M ${xMid} ${yTopI} A ${rInner} ${rInner} 0 1 0 ${xMid} ${yBotI} A ${rInner} ${rInner} 0 1 0 ${xMid} ${yTopI} Z`,
    };
  }

  const largeArc = delta > 0.5 ? 1 : 0;
  const startRad = (startPct * 360 - 90) * (Math.PI / 180);
  const endRad = (endPct * 360 - 90) * (Math.PI / 180);

  const x1O = (cx + rOuter * Math.cos(startRad)).toFixed(4);
  const y1O = (cy + rOuter * Math.sin(startRad)).toFixed(4);
  const x2O = (cx + rOuter * Math.cos(endRad)).toFixed(4);
  const y2O = (cy + rOuter * Math.sin(endRad)).toFixed(4);
  const x1I = (cx + rInner * Math.cos(endRad)).toFixed(4);
  const y1I = (cy + rInner * Math.sin(endRad)).toFixed(4);
  const x2I = (cx + rInner * Math.cos(startRad)).toFixed(4);
  const y2I = (cy + rInner * Math.sin(startRad)).toFixed(4);

  return {
    d: `M ${x1O} ${y1O} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2O} ${y2O} L ${x1I} ${y1I} A ${rInner} ${rInner} 0 ${largeArc} 0 ${x2I} ${y2I} Z`,
  };
}

export function DashboardView({
  activeMonth,
  tiles,
  tile,
  trend,
  split,
  costByCategory,
}: DashboardResponse) {
  const router = useRouter();
  const { lang, tr } = useI18n();
  const [trendMetric, setTrendMetric] = useState<"revenue" | "cost">("revenue");

  function selectMonth(month: string) {
    router.push(`/dashboard?month=${encodeURIComponent(month)}`);
  }

  const cashPct = split.totalSen > 0 ? Math.round((split.cashSen / split.totalSen) * 100) : 0;
  const tngPct = split.totalSen > 0 ? 100 - cashPct : 0;

  const costEntries = COST_CATEGORIES.map((category) => ({
    category,
    amountSen: costByCategory[category] ?? 0,
  }));
  const costSlices = buildCostSlices(costEntries);
  const totalCategoryCost = costEntries.reduce((s, e) => s + e.amountSen, 0);

  // SVG Trend Line coordinates
  const chartW = 320;
  const chartH = 110;
  const padX = 16;
  const padY = 14;
  const maxTrendVal = Math.max(
    1,
    ...trend.map((pt) => (trendMetric === "revenue" ? pt.revenueSen : pt.costSen)),
  );
  const trendPoints = trend.map((pt, idx) => {
    const val = trendMetric === "revenue" ? pt.revenueSen : pt.costSen;
    const x =
      trend.length <= 1
        ? chartW / 2
        : padX + (idx / (trend.length - 1)) * (chartW - padX * 2);
    const y = chartH - padY - (val / maxTrendVal) * (chartH - padY * 2);
    return { ...pt, val, x, y };
  });
  const polylinePoints = trendPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const lineColor = trendMetric === "revenue" ? "#2563eb" : "#d97706";

  const statusBadge = (status: "open" | "closed" | "reopened") => {
    if (status === "closed") return "bg-brand-light text-brand-dark";
    if (status === "reopened") return "bg-cost-light text-cost";
    return "bg-tng-light text-tng";
  };

  return (
    <div className="space-y-4">
      {/* Header & Month Picker */}
      <div className="flex items-center justify-between gap-2 bg-card border border-line rounded-2xl p-3.5 shadow-sm">
        <h1 className="text-lg font-extrabold text-ink-primary">{tr("dash.title")}</h1>
        <MonthSelectorDropdown
          activeMonth={activeMonth}
          options={tiles.map((t) => ({ month: t.month, status: t.status }))}
          onSelect={selectMonth}
        />
      </div>

      {/* Month Tiles Strip */}
      <section className="flex gap-2.5 overflow-x-auto pb-1">
        {tiles.map((item) => {
          const active = item.month === activeMonth;
          return (
            <button
              key={item.month}
              type="button"
              onClick={() => selectMonth(item.month)}
              className={`shrink-0 min-w-[155px] text-left rounded-2xl p-3 border transition-colors ${
                active
                  ? "bg-card border-brand ring-2 ring-brand/25 shadow-sm"
                  : "bg-card border-line hover:bg-subtle"
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <span className="text-xs font-extrabold text-ink-primary">
                  {formatMonthLabel(item.month, lang)}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge(item.status)}`}>
                  {tr(`status.${item.status}`)}
                </span>
              </div>
              <div
                className={`text-base font-extrabold tabular-nums ${
                  item.netSen >= 0 ? "text-profit" : "text-loss"
                }`}
              >
                {formatMyr(item.netSen)}
              </div>
              <div className="text-[11px] text-ink-muted tabular-nums">
                {tr("dash.revenue")}: {formatMyr(item.revenueSen)}
              </div>
            </button>
          );
        })}
      </section>

      {/* Active Month KPI Card */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-ink-secondary">
            {formatMonthLabel(tile.month, lang)}
          </span>
          <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${statusBadge(tile.status)}`}>
            {tr(`status.${tile.status}`)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div className="p-3 rounded-xl bg-canvas border border-line">
            <div className="text-xs font-semibold text-ink-muted">{tr("dash.revenue")}</div>
            <div className="text-lg font-extrabold text-ink-primary">{formatMyr(tile.revenueSen)}</div>
          </div>
          <div className="p-3 rounded-xl bg-cost-light/50 border border-line">
            <div className="text-xs font-semibold text-cost">{tr("dash.dailyCosts")}</div>
            <div className="text-lg font-extrabold text-cost">{formatMyr(tile.dailyCostSen)}</div>
          </div>
          <div className="p-3 rounded-xl bg-canvas border border-line">
            <div className="text-xs font-semibold text-ink-muted">{tr("dash.grossProfit")}</div>
            <div className={`text-lg font-extrabold ${tile.grossSen >= 0 ? "text-profit" : "text-loss"}`}>
              {formatMyr(tile.grossSen)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-canvas border border-line">
            <div className="text-xs font-semibold text-ink-muted">{tr("dash.operating")}</div>
            <div className="text-lg font-extrabold text-ink-secondary">{formatMyr(tile.operatingSen)}</div>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-profit-light/60 border border-profit-border flex items-center justify-between">
          <span className="text-sm font-bold text-ink-primary">{tr("dash.netProfit")}</span>
          <span
            className={`text-2xl font-extrabold tabular-nums ${
              tile.netSen >= 0 ? "text-profit" : "text-loss"
            }`}
          >
            {formatMyr(tile.netSen)}
          </span>
        </div>
      </section>

      {/* Cash vs TnG Split */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-2.5 shadow-sm">
        <h2 className="text-sm font-bold text-ink-primary">{tr("dash.cashTngSplit")}</h2>
        {split.totalSen === 0 ? (
          <p className="text-xs text-ink-muted">{tr("common.noData")}</p>
        ) : (
          <>
            <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-subtle">
              <div className="bg-cash h-full" style={{ width: `${cashPct}%` }} />
              <div className="bg-tng h-full" style={{ width: `${tngPct}%` }} />
            </div>
            <div className="flex justify-between text-xs font-bold tabular-nums">
              <span className="text-cash">
                {tr("sheet.cashRevenue")}: {formatMyr(split.cashSen)} ({cashPct}%)
              </span>
              <span className="text-tng">
                {tr("sheet.tngRevenue")}: {formatMyr(split.tngSen)} ({tngPct}%)
              </span>
            </div>
          </>
        )}
      </section>

      {/* Cost Category Donut */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <h2 className="text-sm font-bold text-ink-primary">{tr("dash.costDonut")}</h2>
        {costSlices.length === 0 ? (
          <p className="text-xs text-ink-muted">{tr("common.noData")}</p>
        ) : (
          <div className="flex items-center gap-4">
            <svg viewBox="0 0 120 120" className="w-28 h-28 shrink-0" role="img" aria-label={tr("dash.costDonut")}>
              {costSlices.map((slice) => (
                <path
                  key={slice.category}
                  d={getDonutSlice(60, 60, 52, 30, slice.start, slice.end).d}
                  fill={CATEGORY_COLORS[slice.category]}
                />
              ))}
            </svg>
            <div className="flex-1 space-y-1.5 text-xs tabular-nums">
              {costSlices.map((slice) => {
                const pct = Math.round((slice.amountSen / totalCategoryCost) * 100);
                return (
                  <div key={slice.category} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold text-ink-secondary">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[slice.category] }}
                      />
                      {COST_CATEGORY_LABELS[slice.category][lang]}
                    </span>
                    <span className="font-bold text-ink-primary">
                      {formatMyr(slice.amountSen)} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Daily Trend Chart + Clickable Daily Table */}
      <section className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-ink-primary">{tr("dash.trend")}</h2>
          <div className="flex bg-subtle p-1 rounded-lg border border-line text-xs font-bold">
            <button
              type="button"
              onClick={() => setTrendMetric("revenue")}
              className={`px-2.5 py-1 rounded-md ${
                trendMetric === "revenue" ? "bg-card text-tng shadow-sm" : "text-ink-muted"
              }`}
            >
              {tr("dash.trendRevenue")}
            </button>
            <button
              type="button"
              onClick={() => setTrendMetric("cost")}
              className={`px-2.5 py-1 rounded-md ${
                trendMetric === "cost" ? "bg-card text-cost shadow-sm" : "text-ink-muted"
              }`}
            >
              {tr("dash.trendCost")}
            </button>
          </div>
        </div>

        {trend.length === 0 ? (
          <p className="text-xs text-ink-muted">{tr("common.noData")}</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-32" role="img" aria-label={tr("dash.trend")}>
              {trendPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke={lineColor}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePoints}
                />
              )}
              {trendPoints.map((pt) => (
                <circle key={pt.date} cx={pt.x} cy={pt.y} r="4" fill={lineColor}>
                  <title>{`${pt.date}: ${formatMyr(pt.val)}`}</title>
                </circle>
              ))}
            </svg>

            <div className="divide-y divide-line border-t border-line text-xs tabular-nums">
              {trend.map((row) => (
                <Link
                  key={row.date}
                  href={`/?date=${row.date}`}
                  className="flex items-center justify-between py-2.5 hover:bg-subtle/60 px-1 rounded-lg"
                >
                  <span className="font-bold text-ink-primary">{row.date}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-tng">{formatMyr(row.revenueSen)}</span>
                    <span className="font-bold text-cost">-{formatMyr(row.costSen)}</span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
