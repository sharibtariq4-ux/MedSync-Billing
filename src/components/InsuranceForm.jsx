'use client';

import { useState } from 'react';
import { INSURANCE_TYPES } from '@/lib/constants';
import toast from 'react-hot-toast';

export default function InsuranceForm({ onSubmit, initialData = null, isLoading = false }) {
  const [formData, setFormData] = useState(
    initialData || {
      insuranceProvider: '',
      policyType: 'COMMERCIAL',
      memberId: '',
      groupNumber: '',
      planName: '',
      copayOffice: '',
      copaySpecialist: '',
      copayUrgentCare: '',
      copayER: '',
      deductible: '',
      deductibleMet: '',
      outOfPocketMax: '',
      outOfPocketMet: '',
      coveredServices: [],
      effectiveDate: '',
      terminationDate: '',
      notes: '',
    }
  );

  const [errors, setErrors] = useState({});

  const validateForm = () => {
    const newErrors = {};

    if (!formData.insuranceProvider.trim()) newErrors.insuranceProvider = 'Insurance provider is required';
    if (!formData.memberId.trim()) newErrors.memberId = 'Member ID is required';
    if (!formData.effectiveDate) newErrors.effectiveDate = 'Effective date is required';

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

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Insurance Provider Information */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Insurance Provider</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField
            label="Insurance Provider Name"
            name="insuranceProvider"
            placeholder="Blue Cross Blue Shield"
          />
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Policy Type <span className="text-red-500">*</span>
            </label>
            <select
              name="policyType"
              value={formData.policyType}
              onChange={handleChange}
              className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200 transition"
            >
              {Object.entries(INSURANCE_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <InputField label="Member ID" name="memberId" placeholder="ABC123456789" />
          <InputField label="Group Number" name="groupNumber" placeholder="GRP12345" required={false} />
          <InputField label="Plan Name" name="planName" placeholder="PPO Plus" required={false} />
        </div>
      </div>

      {/* Coverage Information */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Coverage & Copay Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField label="Copay - Office Visit" name="copayOffice" type="number" placeholder="25" required={false} />
          <InputField
            label="Copay - Specialist"
            name="copaySpecialist"
            type="number"
            placeholder="50"
            required={false}
          />
          <InputField
            label="Copay - Urgent Care"
            name="copayUrgentCare"
            type="number"
            placeholder="75"
            required={false}
          />
          <InputField label="Copay - ER" name="copayER" type="number" placeholder="250" required={false} />
          <InputField
            label="Annual Deductible"
            name="deductible"
            type="number"
            placeholder="1500"
            required={false}
          />
          <InputField
            label="Deductible Met"
            name="deductibleMet"
            type="number"
            placeholder="500"
            required={false}
          />
          <InputField
            label="Out of Pocket Max"
            name="outOfPocketMax"
            type="number"
            placeholder="5000"
            required={false}
          />
          <InputField
            label="Out of Pocket Met"
            name="outOfPocketMet"
            type="number"
            placeholder="2000"
            required={false}
          />
        </div>
      </div>

      {/* Effective Dates */}
      <div>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Coverage Dates</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <InputField label="Effective Date" name="effectiveDate" type="date" />
          <InputField
            label="Termination Date"
            name="terminationDate"
            type="date"
            required={false}
          />
        </div>
      </div>

      {/* Additional Notes */}
      <div>
        <label className="block text-sm font-semibold text-gray-700 mb-2">Additional Notes</label>
        <textarea
          name="notes"
          value={formData.notes}
          onChange={handleChange}
          placeholder="Any special coverage notes or restrictions..."
          className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200 transition"
          rows="4"
        />
      </div>

      {/* Form Actions */}
      <div className="flex gap-3 pt-4 border-t border-gray-200">
        <button type="submit" disabled={isLoading} className="btn-primary">
          {isLoading ? 'Saving...' : 'Save Insurance Info'}
        </button>
        <button type="reset" className="btn-outline">
          Clear Form
        </button>
      </div>
    </form>
  );
}
