'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { ROLES } from '@/lib/constants';
import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';

/**
 * Patient Appointments Page
 * Patients can view their booked appointments
 */

export default function PatientAppointmentsPage() {
  const [appointments, setAppointments] = useState([]);
  const [filteredAppointments, setFilteredAppointments] = useState([]);
  const [filterStatus, setFilterStatus] = useState('SCHEDULED');
  const [isLoading, setIsLoading] = useState(true);

  // Mock patient appointments
  const mockAppointments = [
    {
      id: 1,
      doctorName: 'Dr. Sarah Johnson',
      specialization: 'General Practitioner',
      date: '2026-05-15',
      time: '09:00 AM',
      reason: 'Initial consultation',
      status: 'SCHEDULED',
      location: 'Room 101',
      phone: '(555) 123-4567',
    },
    {
      id: 2,
      doctorName: 'Dr. Michael Chen',
      specialization: 'Cardiologist',
      date: '2026-05-08',
      time: '02:00 PM',
      reason: 'Follow-up cardiology check',
      status: 'COMPLETED',
      location: 'Room 205',
      phone: '(555) 234-5678',
    },
    {
      id: 3,
      doctorName: 'Dr. Emily Williams',
      specialization: 'Dermatologist',
      date: '2026-05-20',
      time: '10:30 AM',
      reason: 'Skin check',
      status: 'SCHEDULED',
      location: 'Room 303',
      phone: '(555) 345-6789',
    },
  ];

  useEffect(() => {
    setIsLoading(true);
    setTimeout(() => {
      setAppointments(mockAppointments);
      setIsLoading(false);
    }, 800);
  }, []);

  useEffect(() => {
    let filtered = appointments;
    if (filterStatus) {
      filtered = filtered.filter((a) => a.status === filterStatus);
    }
    setFilteredAppointments(filtered);
  }, [appointments, filterStatus]);

  const statusColors = {
    SCHEDULED: 'badge-pending',
    CONFIRMED: 'badge-active',
    COMPLETED: 'badge-active',
    CANCELLED: 'badge-error',
  };

  const statusIcons = {
    SCHEDULED: '📅',
    CONFIRMED: '✅',
    COMPLETED: '🎉',
    CANCELLED: '❌',
  };

  const handleCancelAppointment = (id) => {
    if (confirm('Are you sure you want to cancel this appointment?')) {
      setAppointments((prev) =>
        prev.map((apt) => (apt.id === id ? { ...apt, status: 'CANCELLED' } : apt))
      );
      toast.success('Appointment cancelled');
    }
  };

  const handleReschedule = (id) => {
    toast.info('Redirecting to rescheduling page...');
    // TODO: Redirect to reschedule page
  };

  if (isLoading) {
    return (
      <DashboardLayout requiredRoles={[ROLES.ROLE_PATIENT]}>
        <div className="flex items-center justify-center h-96">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500"></div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_PATIENT]}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-gray-900">My Appointments</h1>
            <p className="text-gray-600 mt-2">
              Total: <span className="font-bold text-primary-600">{filteredAppointments.length}</span>
            </p>
          </div>
          <a href="/appointments/book" className="btn-primary">
            + Book New Appointment
          </a>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-2 border-b border-gray-200 overflow-x-auto">
          {['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-6 py-3 font-semibold border-b-2 transition ${
                filterStatus === status
                  ? 'border-primary-500 text-primary-600'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              {statusIcons[status]} {status}
            </button>
          ))}
        </div>

        {/* Appointments List */}
        {filteredAppointments.length === 0 ? (
          <div className="card text-center py-12">
            <p className="text-gray-600 mb-4">No {filterStatus.toLowerCase()} appointments</p>
            <a href="/appointments/book" className="btn-primary inline-block">
              Book Your First Appointment
            </a>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredAppointments.map((appointment) => (
              <div
                key={appointment.id}
                className="card border-l-4 border-primary-500 hover:shadow-lg transition"
              >
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-4">
                  {/* Doctor Info */}
                  <div>
                    <p className="text-sm text-gray-600">Doctor</p>
                    <p className="text-lg font-bold text-gray-900">{appointment.doctorName}</p>
                    <p className="text-sm text-gray-600">{appointment.specialization}</p>
                  </div>

                  {/* Date & Time */}
                  <div>
                    <p className="text-sm text-gray-600">Date & Time</p>
                    <p className="text-lg font-bold text-gray-900">
                      {new Date(appointment.date).toLocaleDateString()}
                    </p>
                    <p className="text-sm text-gray-600">{appointment.time}</p>
                  </div>

                  {/* Location */}
                  <div>
                    <p className="text-sm text-gray-600">Location</p>
                    <p className="text-lg font-bold text-gray-900">{appointment.location}</p>
                    <p className="text-sm text-gray-600">📱 {appointment.phone}</p>
                  </div>

                  {/* Status */}
                  <div>
                    <p className="text-sm text-gray-600">Status</p>
                    <span className={`badge ${statusColors[appointment.status]} text-lg`}>
                      {statusIcons[appointment.status]} {appointment.status}
                    </span>
                  </div>
                </div>

                {/* Reason */}
                <div className="pt-4 border-t border-gray-200 mb-4">
                  <p className="text-sm text-gray-600">Reason for Visit</p>
                  <p className="text-gray-900">{appointment.reason}</p>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-3 pt-4 border-t border-gray-200">
                  {appointment.status === 'SCHEDULED' && (
                    <>
                      <button onClick={() => handleReschedule(appointment.id)} className="btn-outline">
                        🔄 Reschedule
                      </button>
                      <button
                        onClick={() => handleCancelAppointment(appointment.id)}
                        className="text-red-600 hover:text-red-900 font-semibold"
                      >
                        ❌ Cancel
                      </button>
                    </>
                  )}
                  {appointment.status === 'COMPLETED' && (
                    <>
                      <button className="btn-outline">📋 View Notes</button>
                      <button className="btn-outline">📝 Rate Appointment</button>
                    </>
                  )}
                  {appointment.status !== 'CANCELLED' && (
                    <button className="btn-outline">📞 Contact Doctor</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Info Box */}
        <div className="card bg-blue-50 border-l-4 border-primary-500">
          <h3 className="font-bold text-gray-900 mb-3">📝 Appointment Tips</h3>
          <ul className="space-y-2 text-sm text-gray-700">
            <li>✓ Arrive 10-15 minutes before your appointment</li>
            <li>✓ Bring your insurance card and ID</li>
            <li>✓ Update your contact information to receive reminders</li>
            <li>✓ Cancel at least 24 hours in advance if needed</li>
          </ul>
        </div>
      </div>
    </DashboardLayout>
  );
}
