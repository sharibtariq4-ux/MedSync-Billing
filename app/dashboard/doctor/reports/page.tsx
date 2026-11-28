"use client";

import { PageHeader } from "../../components/WorkspacePage";
import ReportsHub from "../../components/reports/ReportsHub";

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
