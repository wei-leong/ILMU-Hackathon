"use client";

export function DailySheetSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="h-36 rounded-2xl bg-subtle animate-pulse" />
      <div className="h-36 rounded-2xl bg-subtle animate-pulse" />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-24 rounded-2xl bg-subtle animate-pulse" />
        <div className="h-24 rounded-2xl bg-subtle animate-pulse" />
      </div>
      <div className="h-48 rounded-2xl bg-subtle animate-pulse" />
    </div>
  );
}

export function ExpensesSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="h-24 rounded-2xl bg-subtle animate-pulse" />
      <div className="h-44 rounded-2xl bg-subtle animate-pulse" />
    </div>
  );
}

export function MonthCloseSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="h-40 rounded-2xl bg-subtle animate-pulse" />
      <div className="h-48 rounded-2xl bg-subtle animate-pulse" />
    </div>
  );
}
