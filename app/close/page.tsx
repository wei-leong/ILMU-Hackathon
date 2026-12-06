"use client";

import { CloudPage } from "@/components/CloudPage";
import { MonthCloseView } from "@/components/MonthCloseView";
import { MonthCloseSkeleton } from "@/components/Skeletons";
import { cloudRead } from "@/lib/cloud-client";

async function load(query: string) {
  return cloudRead("close", query);
}

export default function ClosePage() {
  return (
    <CloudPage
      param="month"
      load={load}
      skeleton={<MonthCloseSkeleton />}
      render={(props, reload) => <MonthCloseView key={props.activeMonth} {...props} onRefresh={reload} />}
    />
  );
}
