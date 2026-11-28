"use client";

import ReportsHub from "../../components/reports/ReportsHub";
import AdminSectionPage from "../AdminSectionPage";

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
