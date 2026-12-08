// Shared by several portals › shared parts › reports
// Part of this tab: Every report the signed-in person may run, one tab each.
"use client";

import { useState } from "react";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import RevenueReportView from "@/app/_portals/Shared/components/RevenueReportView";
import OperationsReportView from "@/app/_portals/Shared/components/reports/OperationsReportView";
import PayerScorecardView from "@/app/_portals/Shared/components/reports/PayerScorecardView";

type Tab = "revenue" | "payers" | "operations";

/** Every report the signed-in person may run, one tab each. */
export default function ReportsHub() {
  const { can } = useAuth();
  const tabs: Array<{ key: Tab; label: string }> = [
    ...(can("reports.financial") ? [{ key: "revenue" as const, label: "Revenue" }, { key: "payers" as const, label: "Payer scorecard" }] : []),
    ...(can("reports.operational") ? [{ key: "operations" as const, label: "Visits & scheduling" }] : []),
  ];
  const [tab, setTab] = useState<Tab>(tabs[0]?.key ?? "revenue");

  if (!tabs.length) return null;
  return (
    <div className="space-y-6">
      {tabs.length > 1 && (
        <div className="print:hidden">
          <SegmentedTabs label="Report" value={tab} options={tabs} onChange={setTab} />
        </div>
      )}
      {tab === "revenue" && <RevenueReportView />}
      {tab === "payers" && <PayerScorecardView />}
      {tab === "operations" && <OperationsReportView />}
    </div>
  );
}
