'use client';

import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import { useProtectedRoute } from '@/hooks/useProtectedRoute';

/**
 * Dashboard Layout Wrapper - Provides common layout for all protected pages
 */
export default function DashboardLayout({ children, requiredRoles = null }) {
  const { isLoading, isAllowed } = useProtectedRoute(requiredRoles);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-primary-50 to-secondary-50 dark:from-slate-900 dark:to-slate-800 flex items-center justify-center transition-colors">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (!isAllowed) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-primary-50 to-secondary-50 dark:from-slate-900 dark:to-slate-800 flex items-center justify-center transition-colors">
        <div className="text-center">
          <p className="text-xl text-red-600 dark:text-red-400 font-semibold">Access Denied</p>
          <p className="text-gray-600 dark:text-gray-400 mt-2">You don't have permission to access this page</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-900 transition-colors">
      <Navbar />
      <div className="flex">
        <Sidebar />
        <main className="flex-1 md:ml-0">
          <div className="p-4 md:p-8 text-gray-900 dark:text-gray-100">{children}</div>
        </main>
      </div>
    </div>
  );
}
