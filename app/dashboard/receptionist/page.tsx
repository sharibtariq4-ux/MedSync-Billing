"use client";

import WorkspaceOverview from "../components/WorkspaceOverview";
import ReceptionDashboard from "../components/dashboards/ReceptionDashboard";

export default function ReceptionistDashboardPage() {
  return (
    <WorkspaceOverview intro="Today's front desk: arrivals, check-ins, and patients who still need information before their visit.">
      <ReceptionDashboard />
    </WorkspaceOverview>
  );
}
