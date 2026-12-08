// Biller portal › Dashboard · route /dashboard/billing
// Page: The Biller home page. It shows the Biller dashboard.
"use client";

import WorkspaceOverview from "@/app/_portals/Shared/components/WorkspaceOverview";
import BillingDashboard from "@/app/_portals/Biller/Dashboard/BillerDashboardView";

export default function BillingDashboardPage() {
  return (
    <WorkspaceOverview intro="Your revenue cycle work, from coding to collected payments.">
      <BillingDashboard />
    </WorkspaceOverview>
  );
}
