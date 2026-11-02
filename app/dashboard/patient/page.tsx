"use client";

import WorkspaceOverview from "../components/WorkspaceOverview";
import PatientDashboard from "../components/dashboards/PatientDashboard";

export default function PatientPortalPage() {
  return (
    <WorkspaceOverview intro="Your personal health portal: upcoming visits, your record and your account in one place.">
      <PatientDashboard />
    </WorkspaceOverview>
  );
}
