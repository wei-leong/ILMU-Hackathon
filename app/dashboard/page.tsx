"use client";

import { CloudPage } from "@/components/CloudPage";
import { DashboardView } from "@/components/DashboardView";
import { DashboardSkeleton } from "@/components/Skeletons";
import { cloudRead } from "@/lib/cloud-client";

async function load(query: string) {
  return cloudRead("dashboard", query);
}

export default function DashboardPage() {
  return (
    <CloudPage
      param="month"
      load={load}
      skeleton={<DashboardSkeleton />}
      render={(props) => <DashboardView {...props} />}
    />
  );
}
