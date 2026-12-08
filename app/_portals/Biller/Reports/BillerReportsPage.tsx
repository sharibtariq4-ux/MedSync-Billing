"use client";

import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ReportsHub from "@/app/_portals/Shared/components/reports/ReportsHub";

export default function BillingReportsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
        title="Billing Reports"
        description="Revenue, payer performance and receivables for a period, calculated from your claims and posted payments. Every report exports to CSV."
      />
      <ReportsHub />
    </>
  );
}
