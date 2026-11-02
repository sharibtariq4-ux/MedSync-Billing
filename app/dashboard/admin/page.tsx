"use client";

import WorkspaceOverview from "../components/WorkspaceOverview";
import AdminDashboard from "../components/dashboards/AdminDashboard";

export default function AdminDashboardPage() {
  return (
    <WorkspaceOverview intro="Your organization at a glance: people, scheduling, providers and security activity.">
      <AdminDashboard />
    </WorkspaceOverview>
  );
}
