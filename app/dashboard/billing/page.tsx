"use client";

import WorkspaceOverview from "../components/WorkspaceOverview";
import BillingDashboard from "../components/dashboards/BillingDashboard";

export default function BillingDashboardPage() {
  return (
    <WorkspaceOverview intro="Your revenue cycle work, from coding to collected payments.">
      <BillingDashboard />
    </WorkspaceOverview>
  );
}
