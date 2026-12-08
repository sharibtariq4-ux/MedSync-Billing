// Shared by several portals › Workspace Home · route /dashboard
// Page: Sends each signed-in user to their own portal's home page.
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { workspaceHome } from "@/app/lib/roles";

export default function DashboardPage() {
  const router = useRouter();
  const { user } = useAuth();

  useEffect(() => {
    router.replace(workspaceHome(user.role));
  }, [router, user.role]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <p role="status" className="text-sm text-ink-muted">Opening your workspace…</p>
    </main>
  );
}
