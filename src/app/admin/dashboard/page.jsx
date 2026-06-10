'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { ROLES } from '@/lib/constants';

export default function AdminDashboardPage() {
  const { user } = useAuth();

  const stats = [
    {
      label: 'Total Users',
      value: '1,240',
      icon: '👥',
      color: 'bg-blue-100 text-blue-600',
      trend: '+12%',
    },
    {
      label: 'Active Claims',
      value: '5,890',
      icon: '📋',
      color: 'bg-green-100 text-green-600',
      trend: '+8%',
    },
    {
      label: 'Revenue This Month',
      value: '$245,000',
      icon: '💰',
      color: 'bg-purple-100 text-purple-600',
      trend: '+15%',
    },
    {
      label: 'System Uptime',
      value: '99.9%',
      icon: '✓',
      color: 'bg-emerald-100 text-emerald-600',
      trend: 'Stable',
    },
  ];

  const recentActivities = [
    { type: 'user_created', description: 'New receptionist account created', time: '2 hours ago' },
    { type: 'claim_submitted', description: '150 claims submitted to insurance', time: '4 hours ago' },
    { type: 'payment_received', description: 'Payment received: $50,000', time: '6 hours ago' },
    { type: 'error_detected', description: 'System backup completed successfully', time: '8 hours ago' },
  ];

  return (
    <DashboardLayout requiredRoles={[ROLES.ADMIN]}>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Admin Dashboard</h1>
          <p className="text-gray-600 mt-2">Welcome back, {user?.firstName}! Here's your system overview.</p>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {stats.map((stat, idx) => (
            <div key={idx} className="card hover:shadow-elevation transition">
              <div className={`w-12 h-12 ${stat.color} rounded-lg flex items-center justify-center text-2xl mb-4`}>
                {stat.icon}
              </div>
              <p className="text-gray-600 text-sm font-medium">{stat.label}</p>
              <div className="flex items-baseline gap-2 mt-2">
                <p className="text-2xl font-bold text-gray-900">{stat.value}</p>
                <span className="text-sm text-green-600 font-semibold">{stat.trend}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Two Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Recent Activity */}
          <div className="lg:col-span-2 card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Recent Activity</h2>
            <div className="space-y-4">
              {recentActivities.map((activity, idx) => (
                <div key={idx} className="flex items-start gap-4 pb-4 border-b border-gray-200 last:border-0">
                  <div className="w-2 h-2 rounded-full bg-primary-600 mt-2 flex-shrink-0"></div>
                  <div className="flex-1">
                    <p className="text-gray-900 font-medium">{activity.description}</p>
                    <p className="text-sm text-gray-500 mt-1">{activity.time}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Quick Actions</h2>
            <div className="space-y-3">
              <button className="w-full btn-primary justify-start">
                ➕ Add New User
              </button>
              <button className="w-full btn-outline justify-start">
                📋 View Reports
              </button>
              <button className="w-full btn-outline justify-start">
                ⚙️ System Settings
              </button>
              <button className="w-full btn-outline justify-start">
                🔍 Audit Logs
              </button>
            </div>
          </div>
        </div>

        {/* Charts Placeholder */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Revenue Trend</h2>
            <div className="h-64 bg-gradient-to-br from-primary-50 to-secondary-50 rounded-lg flex items-center justify-center text-gray-400">
              📊 Chart Coming Soon
            </div>
          </div>
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Claims Status</h2>
            <div className="h-64 bg-gradient-to-br from-primary-50 to-secondary-50 rounded-lg flex items-center justify-center text-gray-400">
              📈 Chart Coming Soon
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
