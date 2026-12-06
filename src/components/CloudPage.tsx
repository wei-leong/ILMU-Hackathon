"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n";

interface CloudPageProps<P> {
  param: "date" | "month";
  load: (query: string) => Promise<P>;
  render: (props: P, reload: () => void) => React.ReactNode;
  skeleton?: React.ReactNode;
}

function DefaultSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-12 rounded-xl bg-subtle animate-pulse" />
      <div className="h-28 rounded-2xl bg-subtle animate-pulse" />
      <div className="h-28 rounded-2xl bg-subtle animate-pulse" />
    </div>
  );
}

function Loader<P>({ param, load, render, skeleton = <DefaultSkeleton /> }: CloudPageProps<P>) {
  const { tr } = useI18n();
  const value = useSearchParams().get(param);
  const query = value ? `?${param}=${encodeURIComponent(value)}` : "";
  const [state, setState] = useState<{ query: string; props?: P; stale?: boolean } | null>(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const call = ++latest.current;
    load(query).then(
      (props) => {
        if (call === latest.current) setState({ query, props });
      },
      () => {
        if (call === latest.current) {
          setState((prev) => (prev?.query === query && prev.props ? { ...prev, stale: true } : { query }));
        }
      },
    );
  }, [load, query]);

  useEffect(reload, [reload]);

  if (state?.query !== query) return <>{skeleton}</>;
  const errorBanner = (
    <div
      role="alert"
      className="mb-3 p-4 rounded-xl bg-loss-light border border-loss-border text-loss text-sm font-semibold flex items-center justify-between gap-2"
    >
      <span>{tr("error.readUnavailable")}</span>
      <button
        type="button"
        onClick={reload}
        className="px-3 py-1.5 rounded-lg bg-card border border-loss-border text-loss text-xs font-bold"
      >
        {tr("common.retry")}
      </button>
    </div>
  );
  if (!state.props) return errorBanner;
  return (
    <>
      {state.stale && errorBanner}
      {render(state.props, reload)}
    </>
  );
}

export function CloudPage<P>(props: CloudPageProps<P>) {
  return (
    <Suspense fallback={props.skeleton ?? <DefaultSkeleton />}>
      <Loader {...props} />
    </Suspense>
  );
}
