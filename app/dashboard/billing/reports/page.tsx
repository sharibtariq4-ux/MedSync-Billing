"use client";

import { PageHeader } from "../../components/WorkspacePage";
import ReportsHub from "../../components/reports/ReportsHub";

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
