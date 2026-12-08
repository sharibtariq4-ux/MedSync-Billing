// Patient portal › Dashboard · route /dashboard/patient
// Page: The Patient home page. It shows the Patient dashboard.
"use client";

import WorkspaceOverview from "@/app/_portals/Shared/components/WorkspaceOverview";
import PatientDashboard from "@/app/_portals/Patient/Dashboard/PatientDashboardView";

export default function PatientPortalPage() {
  return (
    <WorkspaceOverview intro="Your personal health portal: upcoming visits, your record and your account in one place.">
      <PatientDashboard />
    </WorkspaceOverview>
  );
}
