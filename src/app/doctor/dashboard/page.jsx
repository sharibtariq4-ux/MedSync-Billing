'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { ROLES } from '@/lib/constants';

export default function DoctorDashboardPage() {
  const { user } = useAuth();

  const todayStats = [
    { label: 'Appointments Today', value: '8', icon: '📅' },
    { label: 'Pending Prescriptions', value: '5', icon: '💊' },
    { label: 'Patient Messages', value: '12', icon: '💬' },
    { label: 'Medical Records', value: '156', icon: '📋' },
  ];

  const myPatients = [
    { id: 1, name: 'John Smith', condition: 'Hypertension', status: 'Stable' },
    { id: 2, name: 'Maria Garcia', condition: 'Diabetes Type 2', status: 'Monitoring' },
    { id: 3, name: 'Robert Williams', condition: 'COPD', status: 'Stable' },
  ];

  const todayAppointments = [
    { time: '09:00 AM', patient: 'John Smith', type: 'Follow-up', duration: '30 min' },
    { time: '10:00 AM', patient: 'Maria Garcia', type: 'Consultation', duration: '45 min' },
    { time: '11:00 AM', patient: 'Robert Williams', type: 'Procedure', duration: '60 min' },
  ];

  return (
    <DashboardLayout requiredRoles={[ROLES.DOCTOR]}>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Doctor Dashboard</h1>
          <p className="text-gray-600 mt-2">Welcome, Dr. {user?.lastName}! Here's your daily overview.</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {todayStats.map((stat, idx) => (
            <div key={idx} className="card hover:shadow-elevation transition">
              <div className="text-4xl mb-4">{stat.icon}</div>
              <p className="text-gray-600 text-sm font-medium">{stat.label}</p>
              <p className="text-3xl font-bold text-gray-900 mt-2">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Main Content */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Today's Schedule */}
          <div className="lg:col-span-2 card">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900">Today's Schedule</h2>
              <span className="badge badge-info">{todayAppointments.length} Appointments</span>
            </div>
            <div className="space-y-4">
              {todayAppointments.map((apt, idx) => (
                <div key={idx} className="flex items-center justify-between p-4 bg-gradient-to-r from-primary-50 to-secondary-50 rounded-lg">
                  <div>
                    <p className="font-semibold text-gray-900">{apt.time}</p>
                    <p className="text-sm text-gray-600">{apt.patient}</p>
                    <div className="flex gap-2 mt-2">
                      <span className="badge badge-success text-xs">{apt.type}</span>
                      <span className="text-xs text-gray-500">{apt.duration}</span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button className="btn-primary text-sm py-1 px-3">View</button>
                    <button className="btn-outline text-sm py-1 px-3">Notes</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Quick Actions</h2>
            <div className="space-y-3">
              <button className="w-full btn-primary justify-start text-left">
                📝 New Prescription
              </button>
              <button className="w-full btn-outline justify-start text-left">
                🤖 MedBot Assistant
              </button>
              <button className="w-full btn-outline justify-start text-left">
                📋 Medical Notes
              </button>
              <button className="w-full btn-outline justify-start text-left">
                📊 Patient Records
              </button>
            </div>
          </div>
        </div>

        {/* My Patients */}
        <div className="card">
          <h2 className="text-xl font-bold text-gray-900 mb-6">My Patients</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {myPatients.map((patient) => (
              <div key={patient.id} className="p-4 bg-gray-50 rounded-lg hover:shadow-card transition">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-gray-900">{patient.name}</h3>
                  <span className={`badge ${patient.status === 'Stable' ? 'badge-success' : 'badge-warning'}`}>
                    {patient.status}
                  </span>
                </div>
                <p className="text-sm text-gray-600 mb-4">{patient.condition}</p>
                <button className="w-full btn-outline text-sm py-2">View Patient</button>
              </div>
            ))}
          </div>
        </div>

        {/* MedBot Chat Widget Preview */}
        <div className="card bg-gradient-to-br from-primary-50 to-secondary-50">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-gray-900">🤖 MedBot AI Assistant</h2>
              <p className="text-gray-600 mt-2">Get instant medical insights and patient support suggestions</p>
            </div>
            <button className="btn-primary">Launch MedBot</button>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
