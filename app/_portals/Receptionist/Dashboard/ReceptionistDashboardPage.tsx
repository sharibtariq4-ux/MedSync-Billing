"use client";

import WorkspaceOverview from "@/app/_portals/Shared/components/WorkspaceOverview";
import ReceptionDashboard from "@/app/_portals/Receptionist/Dashboard/ReceptionistDashboardView";

export default function ReceptionistDashboardPage() {
  return (
    <WorkspaceOverview intro="Today's front desk: arrivals, check-ins, and patients who still need information before their visit.">
      <ReceptionDashboard />
    </WorkspaceOverview>
  );
}
