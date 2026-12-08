// Doctor portal › Dashboard · route /dashboard/doctor
// Page: The Doctor home page. It shows the Doctor dashboard.
"use client";

import WorkspaceOverview from "@/app/_portals/Shared/components/WorkspaceOverview";
import DoctorDashboard from "@/app/_portals/Doctor/Dashboard/DoctorDashboardView";

export default function DoctorDashboardPage() {
  return (
    <WorkspaceOverview intro="Your clinic day: who's next, who's waiting, and the visits still ahead.">
      <DoctorDashboard />
    </WorkspaceOverview>
  );
}
