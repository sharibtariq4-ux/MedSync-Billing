'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { ROLES } from '@/lib/constants';
import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';

/**
 * Doctor Availability Management Page
 * Doctors can set their available time slots and manage schedules
 * 
 * Database Structure (MySQL-ready):
 * TABLE doctor_availability (
 *   id INT PRIMARY KEY AUTO_INCREMENT,
 *   doctor_id INT NOT NULL,
 *   date DATE NOT NULL,
 *   start_time TIME NOT NULL,
 *   end_time TIME NOT NULL,
 *   slot_duration INT DEFAULT 30 (minutes),
 *   is_available BOOLEAN DEFAULT 1,
 *   notes TEXT,
 *   created_at TIMESTAMP,
 *   FOREIGN KEY (doctor_id) REFERENCES users(id)
 * )
 */

export default function DoctorAvailabilityPage() {
  const [availability, setAvailability] = useState([]);
  const [newSlot, setNewSlot] = useState({
    date: '',
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30',
    notes: '',
  });

  const [showForm, setShowForm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Mock availability data
  const mockAvailability = [
    {
      id: 1,
      date: '2026-05-15',
      startTime: '08:00',
      endTime: '12:00',
      slotDuration: 30,
      notes: 'Morning slots',
      status: 'ACTIVE',
    },
    {
      id: 2,
      date: '2026-05-15',
      startTime: '14:00',
      endTime: '17:00',
      slotDuration: 30,
      notes: 'Afternoon slots',
      status: 'ACTIVE',
    },
    {
      id: 3,
      date: '2026-05-16',
      startTime: '08:00',
      endTime: '12:00',
      slotDuration: 30,
      notes: '',
      status: 'ACTIVE',
    },
  ];

  useEffect(() => {
    setAvailability(mockAvailability);
  }, []);

  const handleAddSlot = async (e) => {
    e.preventDefault();
    if (!newSlot.date || !newSlot.startTime || !newSlot.endTime) {
      toast.error('Please fill all required fields');
      return;
    }

    setIsLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 800));
      const slot = { ...newSlot, id: Date.now(), status: 'ACTIVE' };
      setAvailability((prev) => [...prev, slot]);
      setNewSlot({ date: '', startTime: '08:00', endTime: '17:00', slotDuration: '30', notes: '' });
      setShowForm(false);
      toast.success('Availability slot added');
    } catch (error) {
      toast.error('Failed to add slot');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteSlot = (id) => {
    if (confirm('Remove this availability slot?')) {
      setAvailability((prev) => prev.filter((slot) => slot.id !== id));
      toast.success('Slot removed');
    }
  };

  const calculateSlots = (startTime, endTime, duration) => {
    const [startHour, startMin] = startTime.split(':').map(Number);
    const [endHour, endMin] = endTime.split(':').map(Number);
    const startTotal = startHour * 60 + startMin;
    const endTotal = endHour * 60 + endMin;
    return Math.floor((endTotal - startTotal) / duration);
  };

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_DOCTOR]}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-gray-900">My Availability</h1>
            <p className="text-gray-600 mt-2">Manage your appointment schedule and time slots</p>
          </div>
          <button
            onClick={() => setShowForm(!showForm)}
            className="btn-primary"
          >
            {showForm ? '✕ Cancel' : '+ Add Availability'}
          </button>
        </div>

        {/* Add Slot Form */}
        {showForm && (
          <div className="card bg-blue-50 border-l-4 border-primary-500">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Add Availability Slot</h3>
            <form onSubmit={handleAddSlot} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={newSlot.date}
                    onChange={(e) => setNewSlot({ ...newSlot, date: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Slot Duration (minutes) <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={newSlot.slotDuration}
                    onChange={(e) => setNewSlot({ ...newSlot, slotDuration: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-4 py-2"
                  >
                    <option value="15">15 minutes</option>
                    <option value="30">30 minutes</option>
                    <option value="45">45 minutes</option>
                    <option value="60">60 minutes</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Start Time <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="time"
                    value={newSlot.startTime}
                    onChange={(e) => setNewSlot({ ...newSlot, startTime: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    End Time <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="time"
                    value={newSlot.endTime}
                    onChange={(e) => setNewSlot({ ...newSlot, endTime: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-4 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Notes</label>
                <textarea
                  value={newSlot.notes}
                  onChange={(e) => setNewSlot({ ...newSlot, notes: e.target.value })}
                  placeholder="e.g., Morning slots, Emergency availability"
                  className="w-full rounded-lg border border-gray-300 px-4 py-2"
                  rows="2"
                />
              </div>

              <div className="flex gap-3">
                <button type="submit" disabled={isLoading} className="btn-primary">
                  {isLoading ? 'Adding...' : 'Add Slot'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="btn-outline"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Availability Slots */}
        <div className="space-y-4">
          {availability.length === 0 ? (
            <div className="card text-center py-12">
              <p className="text-gray-600 mb-4">No availability slots set yet</p>
              <button onClick={() => setShowForm(true)} className="btn-primary inline-block">
                Add Your First Slot
              </button>
            </div>
          ) : (
            availability.map((slot) => (
              <div key={slot.id} className="card">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h4 className="font-semibold text-gray-900">
                        {new Date(slot.date).toLocaleDateString('en-US', {
                          weekday: 'long',
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })}
                      </h4>
                      <span className="badge badge-active">Active</span>
                    </div>
                    <p className="text-sm text-gray-600">
                      🕐 {slot.startTime} - {slot.endTime} ({calculateSlots(slot.startTime, slot.endTime, parseInt(slot.slotDuration))} slots of {slot.slotDuration} min)
                    </p>
                    {slot.notes && (
                      <p className="text-sm text-gray-700 mt-2">📝 {slot.notes}</p>
                    )}
                  </div>
                  <button
                    onClick={() => handleDeleteSlot(slot.id)}
                    className="text-red-600 hover:text-red-900 font-semibold"
                  >
                    ✕ Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Info Box */}
        <div className="card bg-blue-50 border-l-4 border-primary-500">
          <h3 className="font-bold text-gray-900 mb-3">ℹ️ Tips for Managing Availability</h3>
          <ul className="space-y-2 text-sm text-gray-700">
            <li>✓ Set multiple time slots per day for better patient access</li>
            <li>✓ Adjust slot duration based on appointment type</li>
            <li>✓ Add notes to indicate special availability (e.g., emergency only)</li>
            <li>✓ Remove slots when you're unavailable to prevent double booking</li>
          </ul>
        </div>
      </div>
    </DashboardLayout>
  );
}
