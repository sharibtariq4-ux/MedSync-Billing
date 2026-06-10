'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';

/**
 * AppointmentForm Component
 * Form for booking new appointments
 * 
 * Database Structure (MySQL-ready):
 * TABLE appointments (
 *   id INT PRIMARY KEY AUTO_INCREMENT,
 *   patient_id INT NOT NULL,
 *   doctor_id INT NOT NULL,
 *   appointment_date DATE NOT NULL,
 *   appointment_time TIME NOT NULL,
 *   appointment_type ENUM('NEW', 'FOLLOW_UP', 'CHECKUP') NOT NULL,
 *   reason TEXT,
 *   status ENUM('SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW') DEFAULT 'SCHEDULED',
 *   notes TEXT,
 *   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 *   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 *   FOREIGN KEY (patient_id) REFERENCES patients(id),
 *   FOREIGN KEY (doctor_id) REFERENCES users(id)
 * )
 */

export default function AppointmentForm({ 
  onSubmit, 
  initialData = null, 
  isLoading = false,
  selectedDate = null,
  selectedTime = null 
}) {
  const [formData, setFormData] = useState(
    initialData || {
      patientId: '',
      doctorId: '',
      appointmentDate: selectedDate ? selectedDate.toISOString().split('T')[0] : '',
      appointmentTime: selectedTime || '',
      appointmentType: 'NEW',
      reason: '',
      notes: '',
    }
  );

  const [errors, setErrors] = useState({});

  // Mock doctors list
  const doctors = [
    { id: 1, name: 'Dr. Sarah Johnson', specialization: 'General Practitioner' },
    { id: 2, name: 'Dr. Michael Chen', specialization: 'Cardiologist' },
    { id: 3, name: 'Dr. Emily Williams', specialization: 'Dermatologist' },
    { id: 4, name: 'Dr. James Brown', specialization: 'Orthopedist' },
  ];

  const validateForm = () => {
    const newErrors = {};

    if (!formData.patientId) newErrors.patientId = 'Patient selection required';
    if (!formData.doctorId) newErrors.doctorId = 'Doctor selection required';
    if (!formData.appointmentDate) newErrors.appointmentDate = 'Appointment date required';
    if (!formData.appointmentTime) newErrors.appointmentTime = 'Appointment time required';
    if (!formData.appointmentType) newErrors.appointmentType = 'Appointment type required';
    if (!formData.reason.trim()) newErrors.reason = 'Reason for appointment required';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      toast.error('Please fix all errors');
      return;
    }
    await onSubmit(formData);
  };

  const InputField = ({ label, name, type = 'text', required = true, placeholder = '' }) => (
    <div>
      <label className="block text-sm font-semibold text-gray-700 mb-2">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        type={type}
        name={name}
        value={formData[name]}
        onChange={handleChange}
        placeholder={placeholder}
        className={`w-full rounded-lg border px-4 py-2 transition ${
          errors[name]
            ? 'border-red-500 bg-red-50'
            : 'border-gray-300 focus:border-primary-500 focus:ring-2 focus:ring-primary-200'
        }`}
      />
      {errors[name] && <p className="text-red-600 text-sm mt-1">{errors[name]}</p>}
    </div>
  );

  const SelectField = ({ label, name, options, required = true }) => (
    <div>
      <label className="block text-sm font-semibold text-gray-700 mb-2">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <select
        name={name}
        value={formData[name]}
        onChange={handleChange}
        className={`w-full rounded-lg border px-4 py-2 transition ${
          errors[name]
            ? 'border-red-500 bg-red-50'
            : 'border-gray-300 focus:border-primary-500 focus:ring-2 focus:ring-primary-200'
        }`}
      >
        <option value="">-- Select {label} --</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {errors[name] && <p className="text-red-600 text-sm mt-1">{errors[name]}</p>}
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Patient & Doctor Selection */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Appointment Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SelectField
            label="Patient"
            name="patientId"
            options={[
              { value: '1', label: 'John Doe' },
              { value: '2', label: 'Jane Smith' },
              { value: '3', label: 'Robert Johnson' },
            ]}
          />

          <SelectField
            label="Doctor"
            name="doctorId"
            options={doctors.map((doc) => ({
              value: doc.id.toString(),
              label: `${doc.name} (${doc.specialization})`,
            }))}
          />
        </div>
      </div>

      {/* Date & Time Selection */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Date & Time</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField label="Appointment Date" name="appointmentDate" type="date" />
          <InputField label="Appointment Time" name="appointmentTime" type="time" />
        </div>
      </div>

      {/* Appointment Type & Reason */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Appointment Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <SelectField
            label="Appointment Type"
            name="appointmentType"
            options={[
              { value: 'NEW', label: 'New Patient Visit' },
              { value: 'FOLLOW_UP', label: 'Follow-up Visit' },
              { value: 'CHECKUP', label: 'Regular Checkup' },
            ]}
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Reason for Appointment <span className="text-red-500">*</span>
          </label>
          <textarea
            name="reason"
            value={formData.reason}
            onChange={handleChange}
            placeholder="Describe the reason for appointment..."
            className={`w-full rounded-lg border px-4 py-2 transition ${
              errors.reason
                ? 'border-red-500 bg-red-50'
                : 'border-gray-300 focus:border-primary-500 focus:ring-2 focus:ring-primary-200'
            }`}
            rows="4"
          />
          {errors.reason && <p className="text-red-600 text-sm mt-1">{errors.reason}</p>}
        </div>
      </div>

      {/* Additional Notes */}
      <div>
        <label className="block text-sm font-semibold text-gray-700 mb-2">Additional Notes</label>
        <textarea
          name="notes"
          value={formData.notes}
          onChange={handleChange}
          placeholder="Any additional information for the doctor..."
          className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200 transition"
          rows="3"
        />
      </div>

      {/* Form Actions */}
      <div className="flex gap-3 pt-4 border-t border-gray-200">
        <button type="submit" disabled={isLoading} className="btn-primary">
          {isLoading ? 'Booking...' : 'Book Appointment'}
        </button>
        <button type="reset" className="btn-outline">
          Clear Form
        </button>
      </div>
    </form>
  );
}
