"use client";

import WorkspaceOverview from "@/app/_portals/Shared/components/WorkspaceOverview";
import AdminDashboard from "@/app/_portals/Admin/Dashboard/AdminDashboardView";

export default function AdminDashboardPage() {
  return (
    <WorkspaceOverview intro="Your organization at a glance: people, scheduling, providers and security activity.">
      <AdminDashboard />
    </WorkspaceOverview>
  );
}
