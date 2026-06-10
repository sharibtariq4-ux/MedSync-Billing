'use client';

import { useState } from 'react';

/**
 * TimeSlotPicker Component
 * Displays available time slots for appointment booking
 */
export default function TimeSlotPicker({ 
  selectedSlot, 
  onSlotSelect,
  availableSlots = [],
  doctorId = null
}) {
  // Mock available time slots
  const mockSlots = [
    { time: '08:00 AM', available: true, doctorId: 1 },
    { time: '08:30 AM', available: false, doctorId: 1 },
    { time: '09:00 AM', available: true, doctorId: 1 },
    { time: '09:30 AM', available: true, doctorId: 1 },
    { time: '10:00 AM', available: false, doctorId: 1 },
    { time: '10:30 AM', available: true, doctorId: 1 },
    { time: '11:00 AM', available: true, doctorId: 1 },
    { time: '01:00 PM', available: true, doctorId: 1 },
    { time: '01:30 PM', available: true, doctorId: 1 },
    { time: '02:00 PM', available: false, doctorId: 1 },
    { time: '02:30 PM', available: true, doctorId: 1 },
    { time: '03:00 PM', available: true, doctorId: 1 },
    { time: '03:30 PM', available: true, doctorId: 1 },
    { time: '04:00 PM', available: true, doctorId: 1 },
  ];

  const slots = availableSlots.length > 0 ? availableSlots : mockSlots;

  return (
    <div className="card">
      <h3 className="text-lg font-bold text-gray-900 mb-4">Select Time Slot</h3>
      
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
        {slots.map((slot) => (
          <button
            key={slot.time}
            onClick={() => slot.available && onSlotSelect(slot.time)}
            disabled={!slot.available}
            className={`py-3 rounded-lg font-semibold transition ${
              !slot.available
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                : selectedSlot === slot.time
                ? 'bg-primary-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-primary-100'
            }`}
          >
            {slot.time}
          </button>
        ))}
      </div>

      {slots.filter(s => s.available).length === 0 && (
        <div className="mt-4 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <p className="text-yellow-800 text-sm">No available slots for this date. Please choose another date.</p>
        </div>
      )}

      {selectedSlot && (
        <div className="mt-4 bg-primary-50 border border-primary-200 rounded-lg p-4">
          <p className="text-sm text-gray-600">Selected Time</p>
          <p className="text-lg font-bold text-primary-600">{selectedSlot}</p>
        </div>
      )}
    </div>
  );
}
