import type { ReactNode } from "react";
import { AuthProvider } from "../lib/auth/AuthProvider";
import AppShell from "./shell/AppShell";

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
