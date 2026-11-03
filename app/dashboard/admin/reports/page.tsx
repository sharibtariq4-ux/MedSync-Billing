"use client";

import RevenueReportView from "../../components/RevenueReportView";
import AdminSectionPage from "../AdminSectionPage";

export default function AdminReportsPage() {
  return (
    <AdminSectionPage
      title="Financial Reports"
      description="Revenue cycle performance for the organization, calculated from claims, posted payments, denials and refunds."
    >
      <RevenueReportView />
    </AdminSectionPage>
  );
}
