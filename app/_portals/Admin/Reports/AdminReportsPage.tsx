// Admin portal › Reports · route /dashboard/admin/reports
// Page: The "Reports" page. Revenue, payer performance and scheduling reports, each exportable to CSV.
"use client";

import ReportsHub from "@/app/_portals/Shared/components/reports/ReportsHub";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

export default function AdminReportsPage() {
  return (
    <AdminSectionPage
      title="Reports"
      description="Revenue, payer performance and visit scheduling for the organization, calculated from claims, payments, denials and appointments. Every report exports to CSV."
    >
      <ReportsHub />
    </AdminSectionPage>
  );
}
