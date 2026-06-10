'use client';

import DashboardLayout from '@/components/DashboardLayout';
import PatientForm from '@/components/PatientForm';
import InsuranceForm from '@/components/InsuranceForm';
import MedicalHistoryForm from '@/components/MedicalHistoryForm';
import EmergencyContactForm from '@/components/EmergencyContactForm';
import { ROLES } from '@/lib/constants';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import toast from 'react-hot-toast';

/**
 * Patient Details Page - Comprehensive patient profile
 * 
 * Displays/Edits:
 * - Patient demographics
 * - Insurance information
 * - Medical history
 * - Emergency contacts
 * - Appointment history (link to appointments)
 * - Billing information (link to invoices)
 */

export default function PatientDetailsPage() {
  const params = useParams();
  const patientId = params.id;

  const [activeTab, setActiveTab] = useState('demographics');
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Mock patient data
  const mockPatient = {
    id: patientId,
    firstName: 'John',
    lastName: 'Doe',
    dateOfBirth: '1985-06-15',
    gender: 'M',
    ssn: '123-45-6789',
    phone: '(555) 123-4567',
    email: 'john.doe@email.com',
    streetAddress: '123 Main St',
    city: 'New York',
    state: 'NY',
    zipCode: '10001',
    allergies: 'Penicillin',
    currentMedications: 'Metformin 500mg',
    emergencyContactName: 'Jane Doe',
    emergencyContactPhone: '(555) 987-6543',
    emergencyContactRelation: 'Spouse',
    registeredDate: '2026-01-10',
  };

  const mockInsurance = {
    insuranceProvider: 'Blue Cross Blue Shield',
    policyType: 'COMMERCIAL',
    memberId: 'ABC123456789',
    groupNumber: 'GRP12345',
    planName: 'PPO Plus',
    copayOffice: '25',
    copaySpecialist: '50',
    deductible: '1500',
    effectiveDate: '2025-01-01',
    notes: 'Primary insurance',
  };

  const mockMedicalHistory = [
    { id: 1, condition: 'Type 2 Diabetes', status: 'ACTIVE', diagnosisDate: '2015-05-10' },
    { id: 2, condition: 'Hypertension', status: 'ACTIVE', diagnosisDate: '2018-03-15' },
  ];

  const mockEmergencyContacts = [
    {
      id: 1,
      name: 'Jane Doe',
      relationship: 'SPOUSE',
      phone: '(555) 987-6543',
      isPrimary: true,
    },
    {
      id: 2,
      name: 'John Smith',
      relationship: 'PARENT',
      phone: '(555) 876-5432',
      isPrimary: false,
    },
  ];

  const handlePatientUpdate = async (data) => {
    setIsLoading(true);
    try {
      // TODO: Call backend API
      // await apiRequest.put(`/patients/${patientId}`, data);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      toast.success('Patient information updated');
      setIsEditing(false);
    } catch (error) {
      toast.error('Failed to update patient');
    } finally {
      setIsLoading(false);
    }
  };

  const handleInsuranceUpdate = async (data) => {
    setIsLoading(true);
    try {
      // TODO: Call backend API
      // await apiRequest.put(`/patients/${patientId}/insurance`, data);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      toast.success('Insurance information updated');
      setIsEditing(false);
    } catch (error) {
      toast.error('Failed to update insurance');
    } finally {
      setIsLoading(false);
    }
  };

  const handleMedicalHistoryUpdate = async (data) => {
    setIsLoading(true);
    try {
      // TODO: Call backend API
      // await apiRequest.put(`/patients/${patientId}/medical-history`, { conditions: data });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      toast.success('Medical history updated');
    } catch (error) {
      toast.error('Failed to update medical history');
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmergencyContactsUpdate = async (data) => {
    setIsLoading(true);
    try {
      // TODO: Call backend API
      // await apiRequest.put(`/patients/${patientId}/emergency-contacts`, { contacts: data });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      toast.success('Emergency contacts updated');
    } catch (error) {
      toast.error('Failed to update emergency contacts');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-gray-900">
              {mockPatient.firstName} {mockPatient.lastName}
            </h1>
            <p className="text-gray-600 mt-2">Patient ID: {patientId}</p>
          </div>
          <div className="flex gap-3">
            <button className="btn-outline">📋 Medical Records</button>
            <button className="btn-outline">📅 Appointments</button>
            <button className="btn-primary">💰 Billing</button>
          </div>
        </div>

        {/* Patient Summary Card */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="card">
            <p className="text-gray-600 text-sm">Date of Birth</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">
              {new Date(mockPatient.dateOfBirth).toLocaleDateString()}
            </p>
          </div>
          <div className="card">
            <p className="text-gray-600 text-sm">Age</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">
              {new Date().getFullYear() - new Date(mockPatient.dateOfBirth).getFullYear()} years
            </p>
          </div>
          <div className="card">
            <p className="text-gray-600 text-sm">Phone</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">{mockPatient.phone}</p>
          </div>
          <div className="card">
            <p className="text-gray-600 text-sm">Registered</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">
              {new Date(mockPatient.registeredDate).toLocaleDateString()}
            </p>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex gap-2 border-b border-gray-200 overflow-x-auto">
          {['demographics', 'insurance', 'medical', 'emergency'].map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setActiveTab(tab);
                setIsEditing(false);
              }}
              className={`px-6 py-3 font-semibold border-b-2 transition ${
                activeTab === tab
                  ? 'border-primary-500 text-primary-600'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab === 'demographics' && '👤 Demographics'}
              {tab === 'insurance' && '🏥 Insurance'}
              {tab === 'medical' && '📋 Medical History'}
              {tab === 'emergency' && '🚨 Emergency'}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div>
          {/* Demographics Tab */}
          {activeTab === 'demographics' && (
            <div className="card">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-2xl font-bold text-gray-900">Patient Demographics</h2>
                {!isEditing && (
                  <button onClick={() => setIsEditing(true)} className="btn-primary">
                    Edit Information
                  </button>
                )}
              </div>

              {isEditing ? (
                <PatientForm
                  initialData={mockPatient}
                  onSubmit={handlePatientUpdate}
                  isLoading={isLoading}
                />
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-sm text-gray-600">First Name</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockPatient.firstName}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Last Name</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockPatient.lastName}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Date of Birth</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {new Date(mockPatient.dateOfBirth).toLocaleDateString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Gender</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockPatient.gender === 'M' ? 'Male' : 'Female'}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">SSN</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockPatient.ssn}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Email</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockPatient.email}
                      </p>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-gray-200">
                    <h3 className="font-bold text-gray-900 mb-4">Address</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <p className="text-sm text-gray-600">Street</p>
                        <p className="text-lg font-semibold text-gray-900 mt-1">
                          {mockPatient.streetAddress}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600">City, State ZIP</p>
                        <p className="text-lg font-semibold text-gray-900 mt-1">
                          {mockPatient.city}, {mockPatient.state} {mockPatient.zipCode}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-gray-200">
                    <h3 className="font-bold text-gray-900 mb-4">Medical Notes</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <p className="text-sm text-gray-600">Allergies</p>
                        <p className="text-lg font-semibold text-gray-900 mt-1">
                          {mockPatient.allergies}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600">Current Medications</p>
                        <p className="text-lg font-semibold text-gray-900 mt-1">
                          {mockPatient.currentMedications}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Insurance Tab */}
          {activeTab === 'insurance' && (
            <div className="card">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-2xl font-bold text-gray-900">Insurance Information</h2>
                {!isEditing && (
                  <button onClick={() => setIsEditing(true)} className="btn-primary">
                    Edit Insurance
                  </button>
                )}
              </div>

              {isEditing ? (
                <InsuranceForm
                  initialData={mockInsurance}
                  onSubmit={handleInsuranceUpdate}
                  isLoading={isLoading}
                />
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-sm text-gray-600">Insurance Provider</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockInsurance.insuranceProvider}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Policy Type</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockInsurance.policyType}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Member ID</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockInsurance.memberId}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Group Number</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        {mockInsurance.groupNumber}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Copay - Office</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        ${mockInsurance.copayOffice}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600">Copay - Specialist</p>
                      <p className="text-lg font-semibold text-gray-900 mt-1">
                        ${mockInsurance.copaySpecialist}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Medical History Tab */}
          {activeTab === 'medical' && (
            <div className="card">
              <MedicalHistoryForm
                initialData={mockMedicalHistory}
                onSubmit={handleMedicalHistoryUpdate}
                isLoading={isLoading}
              />
            </div>
          )}

          {/* Emergency Contacts Tab */}
          {activeTab === 'emergency' && (
            <div className="card">
              <EmergencyContactForm
                initialData={mockEmergencyContacts}
                onSubmit={handleEmergencyContactsUpdate}
                isLoading={isLoading}
              />
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
