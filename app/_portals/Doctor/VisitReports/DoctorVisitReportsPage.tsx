// Doctor portal › Visit Reports · route /dashboard/doctor/reports
// Page: The "Visit Reports" page. No-shows, cancellations and waiting times on your own schedule.
"use client";

import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ReportsHub from "@/app/_portals/Shared/components/reports/ReportsHub";

export default function DoctorReportsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Visit Reports"
        description="No-shows, cancellations and waiting times on your own schedule. Exports to CSV."
      />
      <ReportsHub />
    </>
  );
}
