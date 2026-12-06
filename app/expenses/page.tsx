"use client";

import { CloudPage } from "@/components/CloudPage";
import { ExpensesView } from "@/components/ExpensesView";
import { ExpensesSkeleton } from "@/components/Skeletons";
import { cloudRead } from "@/lib/cloud-client";

async function load(query: string) {
  return cloudRead("expenses", query);
}

export default function ExpensesPage() {
  return (
    <CloudPage
      param="month"
      load={load}
      skeleton={<ExpensesSkeleton />}
      render={(props, reload) => <ExpensesView key={props.activeMonth} {...props} onRefresh={reload} />}
    />
  );
}
