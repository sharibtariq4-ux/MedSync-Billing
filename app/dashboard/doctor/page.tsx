"use client";

import WorkspaceOverview from "../components/WorkspaceOverview";
import DoctorDashboard from "../components/dashboards/DoctorDashboard";

export default function DoctorDashboardPage() {
  return (
    <WorkspaceOverview intro="Your clinic day: who's next, who's waiting, and the visits still ahead.">
      <DoctorDashboard />
    </WorkspaceOverview>
  );
}
