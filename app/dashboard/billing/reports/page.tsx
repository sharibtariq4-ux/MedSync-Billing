"use client";

import { PageHeader } from "../../components/WorkspacePage";
import RevenueReportView from "../../components/RevenueReportView";

export default function BillingReportsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Revenue Cycle"
        title="Billing Reports"
        description="Charges, collections, denials and receivables for a period, calculated from your claims and posted payments."
      />
      <RevenueReportView />
    </>
  );
}
