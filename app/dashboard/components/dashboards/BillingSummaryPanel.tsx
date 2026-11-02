"use client";

import type { BillingSummary } from "../../../lib/api-client";
import { DashboardState, Stat, StatGrid, useDashboardSummary } from "./shared";

/** Live counts from the database. Charge capture and claims workflows arrive in Stage 6. */
export default function BillingSummaryPanel() {
  const { summary, error, refresh } = useDashboardSummary<BillingSummary>();
  if (!summary) return <DashboardState error={error} loading={!summary} onRetry={() => void refresh()} />;
  const claims = Object.values(summary.claimsByStatus).reduce((sum, count) => sum + count, 0);

  return (
    <section aria-labelledby="billing-live" className="mb-8">
      <h2 id="billing-live" className="mb-3 text-lg font-semibold text-ink">From your records</h2>
      <StatGrid>
        <Stat label="Completed visits" value={summary.completedVisitsLast30Days} hint="Last 30 days · ready for charge capture once encounters ship" />
        <Stat label="Claims on file" value={claims} hint={claims ? "In the organization database" : "No database claims yet"} />
        <Stat label="Open denials" value={summary.openDenials} hint="Not yet resolved" tone="attention" />
        <Stat label="Patients without insurance" value={summary.patientsWithoutInsurance} hint="Active patients, no primary policy" href="/dashboard/patients" tone="attention" />
      </StatGrid>
    </section>
  );
}
