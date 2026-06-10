'use client';

import { useState } from 'react';
import { validateEmail, validatePhone, validateSSN, validateZIP } from '@/lib/validation';
import toast from 'react-hot-toast';

export default function PatientForm({ onSubmit, initialData = null, isLoading = false }) {
  const [formData, setFormData] = useState(
    initialData || {
      firstName: '',
      lastName: '',
      dateOfBirth: '',
      gender: '',
      ssn: '',
      phone: '',
      email: '',
      streetAddress: '',
      city: '',
      state: '',
      zipCode: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      medicalHistory: [],
      allergies: '',
      currentMedications: '',
    }
  );

  const [errors, setErrors] = useState({});

  const validateForm = () => {
    const newErrors = {};

    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';
    if (!formData.dateOfBirth) newErrors.dateOfBirth = 'Date of birth is required';
    if (!formData.gender) newErrors.gender = 'Gender is required';
    if (!validateSSN(formData.ssn)) newErrors.ssn = 'Invalid SSN format';
    if (!validatePhone(formData.phone)) newErrors.phone = 'Invalid phone format';
    if (!validateEmail(formData.email)) newErrors.email = 'Invalid email format';
    if (!formData.streetAddress.trim()) newErrors.streetAddress = 'Street address is required';
    if (!formData.city.trim()) newErrors.city = 'City is required';
    if (!formData.state) newErrors.state = 'State is required';
    if (!validateZIP(formData.zipCode)) newErrors.zipCode = 'Invalid ZIP code';
    if (formData.emergencyContactName && !validatePhone(formData.emergencyContactPhone)) {
      newErrors.emergencyContactPhone = 'Invalid emergency contact phone';
    }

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
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Personal Information Section */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Personal Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField label="First Name" name="firstName" placeholder="John" />
          <InputField label="Last Name" name="lastName" placeholder="Doe" />
          <InputField label="Date of Birth" name="dateOfBirth" type="date" />
          <SelectField
            label="Gender"
            name="gender"
            options={[
              { label: 'Male', value: 'M' },
              { label: 'Female', value: 'F' },
              { label: 'Other', value: 'O' },
            ]}
          />
          <InputField label="SSN" name="ssn" placeholder="123-45-6789" />
          <InputField label="Email" name="email" type="email" placeholder="john@example.com" />
          <InputField label="Phone" name="phone" type="tel" placeholder="(555) 123-4567" />
        </div>
      </div>

      {/* Address Information Section */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Address Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField
            label="Street Address"
            name="streetAddress"
            placeholder="123 Main St"
            className="md:col-span-2"
          />
          <InputField label="City" name="city" placeholder="New York" />
          <SelectField
            label="State"
            name="state"
            options={[
              { label: 'California', value: 'CA' },
              { label: 'Texas', value: 'TX' },
              { label: 'New York', value: 'NY' },
              { label: 'Florida', value: 'FL' },
              { label: 'Other', value: 'OTHER' },
            ]}
          />
          <InputField label="ZIP Code" name="zipCode" placeholder="10001" />
        </div>
      </div>

      {/* Medical Information Section */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Medical Information</h3>
        <div className="grid grid-cols-1 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Allergies</label>
            <textarea
              name="allergies"
              value={formData.allergies}
              onChange={handleChange}
              placeholder="List any known allergies (e.g., Penicillin, Peanuts)"
              className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200 transition"
              rows="3"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Current Medications
            </label>
            <textarea
              name="currentMedications"
              value={formData.currentMedications}
              onChange={handleChange}
              placeholder="List current medications (e.g., Metformin 500mg, Lisinopril 10mg)"
              className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200 transition"
              rows="3"
            />
          </div>
        </div>
      </div>

      {/* Emergency Contact Section */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Emergency Contact</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField
            label="Emergency Contact Name"
            name="emergencyContactName"
            placeholder="Jane Doe"
            required={false}
          />
          <InputField
            label="Relationship"
            name="emergencyContactRelation"
            placeholder="Spouse"
            required={false}
          />
          <InputField
            label="Emergency Contact Phone"
            name="emergencyContactPhone"
            type="tel"
            placeholder="(555) 987-6543"
            required={false}
          />
        </div>
      </div>

      {/* Form Actions */}
      <div className="flex gap-3 pt-4 border-t border-gray-200">
        <button type="submit" disabled={isLoading} className="btn-primary">
          {isLoading ? 'Saving...' : 'Save Patient'}
        </button>
        <button type="reset" className="btn-outline">
          Clear Form
        </button>
      </div>
    </form>
  );
}
