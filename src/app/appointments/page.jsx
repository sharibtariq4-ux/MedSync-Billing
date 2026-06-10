'use client';

import { useState, useMemo } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { ROLES } from '@/lib/constants';

export default function AppointmentsPage() {
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDoctor, setFilterDoctor] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Mock appointment data
  const allAppointments = [
    {
      id: 1,
      patientName: 'John Smith',
      doctorName: 'Dr. Sarah Johnson',
      date: '2024-01-15',
      time: '10:00 AM',
      type: 'FOLLOW_UP',
      status: 'SCHEDULED',
      reason: 'Follow-up consultation',
    },
    {
      id: 2,
      patientName: 'Emily Davis',
      doctorName: 'Dr. Michael Chen',
      date: '2024-01-14',
      time: '2:30 PM',
      type: 'NEW',
      status: 'CONFIRMED',
      reason: 'Initial consultation',
    },
    {
      id: 3,
      patientName: 'Robert Wilson',
      doctorName: 'Dr. Sarah Johnson',
      date: '2024-01-10',
      time: '11:00 AM',
      type: 'CHECKUP',
      status: 'COMPLETED',
      reason: 'Annual checkup',
    },
    {
      id: 4,
      patientName: 'Lisa Anderson',
      doctorName: 'Dr. David Martinez',
      date: '2024-01-09',
      time: '3:00 PM',
      type: 'FOLLOW_UP',
      status: 'CANCELLED',
      reason: 'Post-treatment follow-up',
    },
  ];

  // Filter appointments
  const filteredAppointments = useMemo(() => {
    return allAppointments.filter((apt) => {
      const statusMatch = filterStatus === 'all' || apt.status === filterStatus;
      const doctorMatch =
        filterDoctor === '' ||
        apt.doctorName.toLowerCase().includes(filterDoctor.toLowerCase());
      return statusMatch && doctorMatch;
    });
  }, [filterStatus, filterDoctor]);

  // Paginate
  const totalPages = Math.ceil(filteredAppointments.length / itemsPerPage);
  const startIdx = (currentPage - 1) * itemsPerPage;
  const paginatedAppointments = filteredAppointments.slice(
    startIdx,
    startIdx + itemsPerPage
  );

  // Status badge styling
  const getStatusColor = (status) => {
    switch (status) {
      case 'SCHEDULED':
        return 'badge-pending';
      case 'CONFIRMED':
        return 'badge-success';
      case 'COMPLETED':
        return 'badge-success';
      case 'CANCELLED':
        return 'badge-danger';
      case 'NO_SHOW':
        return 'badge-warning';
      default:
        return 'badge-info';
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'SCHEDULED':
        return '📅';
      case 'CONFIRMED':
        return '✅';
      case 'COMPLETED':
        return '✔️';
      case 'CANCELLED':
        return '❌';
      case 'NO_SHOW':
        return '⚠️';
      default:
        return '📋';
    }
  };

  const handleStatusChange = (status) => {
    setFilterStatus(status);
    setCurrentPage(1);
  };

  const handleConfirm = (id) => {
    alert(`Appointment ${id} confirmed`);
  };

  const handleCancel = (id) => {
    alert(`Appointment ${id} cancelled`);
  };

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_ADMIN, ROLES.ROLE_RECEPTIONIST]}>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="heading-2">Appointments Management</h1>
          <p className="text-muted mt-2">
            View and manage all appointments in the system
          </p>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap gap-3 border-b border-gray-200 pb-4">
          {[
            { label: 'All', value: 'all' },
            { label: 'Scheduled', value: 'SCHEDULED' },
            { label: 'Confirmed', value: 'CONFIRMED' },
            { label: 'Completed', value: 'COMPLETED' },
            { label: 'Cancelled', value: 'CANCELLED' },
            { label: 'No Show', value: 'NO_SHOW' },
          ].map((tab) => (
            <button
              key={tab.value}
              onClick={() => handleStatusChange(tab.value)}
              className={`px-4 py-2 rounded-lg font-medium transition-all ${
                filterStatus === tab.value
                  ? 'bg-cyan-500 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Doctor Filter */}
        <div className="card">
          <input
            type="text"
            placeholder="Filter by doctor name..."
            value={filterDoctor}
            onChange={(e) => {
              setFilterDoctor(e.target.value);
              setCurrentPage(1);
            }}
            className="input"
          />
        </div>

        {/* Appointments Table */}
        <div className="card overflow-x-auto">
          {paginatedAppointments.length > 0 ? (
            <table className="w-full">
              <thead className="table-header">
                <tr>
                  <th className="table-cell text-left">Patient</th>
                  <th className="table-cell text-left">Doctor</th>
                  <th className="table-cell text-left">Date & Time</th>
                  <th className="table-cell text-left">Type</th>
                  <th className="table-cell text-left">Status</th>
                  <th className="table-cell text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedAppointments.map((apt) => (
                  <tr key={apt.id} className="table-row">
                    <td className="table-cell">{apt.patientName}</td>
                    <td className="table-cell">{apt.doctorName}</td>
                    <td className="table-cell">
                      {apt.date} @ {apt.time}
                    </td>
                    <td className="table-cell text-sm font-medium">
                      {apt.type}
                    </td>
                    <td className="table-cell">
                      <span className={`badge ${getStatusColor(apt.status)}`}>
                        {getStatusIcon(apt.status)} {apt.status}
                      </span>
                    </td>
                    <td className="table-cell">
                      <div className="flex gap-2">
                        {apt.status === 'SCHEDULED' && (
                          <button
                            onClick={() => handleConfirm(apt.id)}
                            className="btn-sm bg-green-500 text-white hover:bg-green-600 px-3 py-1 rounded"
                          >
                            Confirm
                          </button>
                        )}
                        {(apt.status === 'SCHEDULED' ||
                          apt.status === 'CONFIRMED') && (
                          <button
                            onClick={() => handleCancel(apt.id)}
                            className="btn-sm bg-red-500 text-white hover:bg-red-600 px-3 py-1 rounded"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-center py-8">
              <p className="text-muted">No appointments found</p>
            </div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="px-3 py-2 rounded-lg border border-gray-300 disabled:opacity-50"
            >
              ← Prev
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`px-3 py-2 rounded-lg ${
                  currentPage === page
                    ? 'bg-cyan-500 text-white'
                    : 'border border-gray-300 hover:bg-gray-100'
                }`}
              >
                {page}
              </button>
            ))}
            <button
              onClick={() =>
                setCurrentPage(Math.min(totalPages, currentPage + 1))
              }
              disabled={currentPage === totalPages}
              className="px-3 py-2 rounded-lg border border-gray-300 disabled:opacity-50"
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
