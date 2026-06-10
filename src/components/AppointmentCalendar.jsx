'use client';

import { useState } from 'react';

/**
 * AppointmentCalendar Component
 * Displays interactive calendar for appointment date selection
 */
export default function AppointmentCalendar({ 
  selectedDate, 
  onDateSelect, 
  minDate = new Date(),
  maxDate = new Date(new Date().setDate(new Date().getDate() + 60))
}) {
  const [currentMonth, setCurrentMonth] = useState(new Date());

  const getDaysInMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const getFirstDayOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1).getDay();

  const prevMonth = () => setCurrentMonth(new Date(currentMonth.setMonth(currentMonth.getMonth() - 1)));
  const nextMonth = () => setCurrentMonth(new Date(currentMonth.setMonth(currentMonth.getMonth() + 1)));

  const isDateDisabled = (day) => {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    return date < minDate || date > maxDate || date.getDay() === 0 || date.getDay() === 6; // Disable weekends
  };

  const isDateSelected = (day) => {
    if (!selectedDate) return false;
    return selectedDate.getDate() === day &&
      selectedDate.getMonth() === currentMonth.getMonth() &&
      selectedDate.getFullYear() === currentMonth.getFullYear();
  };

  const handleDateClick = (day) => {
    if (!isDateDisabled(day)) {
      const newDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
      onDateSelect(newDate);
    }
  };

  const daysInMonth = getDaysInMonth(currentMonth);
  const firstDay = getFirstDayOfMonth(currentMonth);
  const days = [];

  for (let i = 0; i < firstDay; i++) {
    days.push(null);
  }

  for (let i = 1; i <= daysInMonth; i++) {
    days.push(i);
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={prevMonth}
          disabled={currentMonth.getMonth() === new Date().getMonth() && 
                    currentMonth.getFullYear() === new Date().getFullYear()}
          className="btn-outline px-3 py-1 disabled:opacity-50"
        >
          ← Prev
        </button>
        <h3 className="text-lg font-bold text-gray-900">
          {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
        </h3>
        <button onClick={nextMonth} className="btn-outline px-3 py-1">
          Next →
        </button>
      </div>

      <div className="grid grid-cols-7 gap-2 mb-6">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
          <div key={day} className="text-center font-bold text-gray-600 text-sm py-2">
            {day}
          </div>
        ))}

        {days.map((day, idx) => (
          <button
            key={idx}
            onClick={() => day && handleDateClick(day)}
            disabled={!day || isDateDisabled(day)}
            className={`py-2 rounded-lg font-semibold transition ${
              !day
                ? 'bg-transparent'
                : isDateDisabled(day)
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                : isDateSelected(day)
                ? 'bg-primary-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-primary-100'
            }`}
          >
            {day}
          </button>
        ))}
      </div>

      {selectedDate && (
        <div className="bg-primary-50 border border-primary-200 rounded-lg p-4">
          <p className="text-sm text-gray-600">Selected Date</p>
          <p className="text-lg font-bold text-primary-600">
            {selectedDate.toLocaleDateString('en-US', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
        </div>
      )}
    </div>
  );
}
