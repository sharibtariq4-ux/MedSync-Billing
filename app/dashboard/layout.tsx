import type { ReactNode } from "react";
import { AuthProvider } from "../lib/auth/AuthProvider";
import AppShell from "@/app/_portals/Shell/AppShell";

export default function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
