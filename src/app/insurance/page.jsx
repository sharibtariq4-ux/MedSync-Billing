'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { ROLES } from '@/lib/constants';
import { useState } from 'react';
import toast from 'react-hot-toast';

/**
 * Insurance Eligibility & Verification Page
 * 
 * Database Structure (MySQL-ready):
 * TABLE insurance_verifications (
 *   id INT PRIMARY KEY AUTO_INCREMENT,
 *   patient_id INT NOT NULL,
 *   verification_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 *   status ENUM('VERIFIED', 'PENDING', 'DENIED', 'EXPIRED') DEFAULT 'PENDING',
 *   member_active BOOLEAN,
 *   copay_office DECIMAL(10, 2),
 *   copay_specialist DECIMAL(10, 2),
 *   deductible DECIMAL(10, 2),
 *   deductible_remaining DECIMAL(10, 2),
 *   out_of_pocket_max DECIMAL(10, 2),
 *   out_of_pocket_remaining DECIMAL(10, 2),
 *   coverage_start_date DATE,
 *   coverage_end_date DATE,
 *   notes TEXT,
 *   verified_by_user_id INT,
 *   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 *   FOREIGN KEY (patient_id) REFERENCES patients(id),
 *   FOREIGN KEY (verified_by_user_id) REFERENCES users(id)
 * )
 */

export default function InsuranceVerificationPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [verifications, setVerifications] = useState([]);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [verificationResult, setVerificationResult] = useState(null);

  // Mock patients for search
  const mockPatients = [
    { id: 1, name: 'John Doe', memberId: 'ABC123456789' },
    { id: 2, name: 'Jane Smith', memberId: 'XYZ987654321' },
    { id: 3, name: 'Robert Johnson', memberId: 'DEF456789123' },
  ];

  const filteredPatients = mockPatients.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.memberId.includes(searchQuery)
  );

  const handleSelectPatient = async (patient) => {
    setSelectedPatient(patient);
    setSearchQuery('');

    // Simulate insurance verification API call
    setIsLoading(true);
    toast.loading('Verifying insurance...', { id: 'verify' });

    try {
      await new Promise((resolve) => setTimeout(resolve, 1500));

      const mockResult = {
        patientId: patient.id,
        verificationDate: new Date().toISOString(),
        status: 'VERIFIED',
        memberActive: true,
        copayOffice: 25,
        copaySpecialist: 50,
        deductible: 1500,
        deductibleRemaining: 750,
        outOfPocketMax: 5000,
        outOfPocketRemaining: 2000,
        coverageStartDate: '2025-01-01',
        coverageEndDate: '2025-12-31',
        notes: 'Coverage verified with insurance provider',
      };

      setVerificationResult(mockResult);
      setVerifications((prev) => [mockResult, ...prev]);
      toast.success('Insurance verified successfully!', { id: 'verify' });
    } catch (error) {
      toast.error('Failed to verify insurance', { id: 'verify' });
    } finally {
      setIsLoading(false);
    }
  };

  const statusColors = {
    VERIFIED: 'bg-green-100 text-green-800 border-green-300',
    PENDING: 'bg-yellow-100 text-yellow-800 border-yellow-300',
    DENIED: 'bg-red-100 text-red-800 border-red-300',
    EXPIRED: 'bg-gray-100 text-gray-800 border-gray-300',
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'VERIFIED':
        return '✅';
      case 'PENDING':
        return '⏳';
      case 'DENIED':
        return '❌';
      case 'EXPIRED':
        return '⚠️';
      default:
        return '❓';
    }
  };

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_RECEPTIONIST, ROLES.ROLE_DOCTOR, ROLES.ROLE_ADMIN]}>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Insurance Verification</h1>
          <p className="text-gray-600 mt-2">Verify patient insurance eligibility and coverage details</p>
        </div>

        {/* Search Section */}
        <div className="card">
          <h2 className="text-lg font-bold text-gray-900 mb-4">Search Patient</h2>
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by patient name or member ID..."
              className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
            />

            {/* Search Results Dropdown */}
            {searchQuery && filteredPatients.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-300 rounded-lg shadow-lg z-10">
                {filteredPatients.map((patient) => (
                  <button
                    key={patient.id}
                    onClick={() => handleSelectPatient(patient)}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 border-b border-gray-100 last:border-b-0"
                  >
                    <p className="font-semibold text-gray-900">{patient.name}</p>
                    <p className="text-sm text-gray-600">ID: {patient.memberId}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Selected Patient Display */}
        {selectedPatient && (
          <div className="card bg-gradient-to-br from-blue-50 to-blue-100 border-l-4 border-blue-500">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-blue-700">Selected Patient</p>
                <p className="text-2xl font-bold text-blue-900">{selectedPatient.name}</p>
                <p className="text-sm text-blue-700 mt-1">Member ID: {selectedPatient.memberId}</p>
              </div>
              <button
                onClick={() => {
                  setSelectedPatient(null);
                  setVerificationResult(null);
                }}
                className="text-blue-600 hover:text-blue-900 font-semibold"
              >
                Change
              </button>
            </div>
          </div>
        )}

        {/* Verification Result */}
        {verificationResult && (
          <div className="space-y-6">
            <div className={`card border-l-4 ${statusColors[verificationResult.status]}`}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <span className="text-3xl">{getStatusIcon(verificationResult.status)}</span>
                  <div>
                    <p className="text-sm text-gray-600">Verification Status</p>
                    <p className="text-2xl font-bold text-gray-900">{verificationResult.status}</p>
                  </div>
                </div>
                <p className="text-sm text-gray-600">
                  {new Date(verificationResult.verificationDate).toLocaleString()}
                </p>
              </div>

              {verificationResult.memberActive && (
                <div className="pt-4 border-t border-gray-200">
                  <p className="text-sm text-green-700 font-semibold">✓ Member is Active</p>
                </div>
              )}
            </div>

            {/* Coverage Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="card">
                <p className="text-gray-600 text-sm">Office Visit Copay</p>
                <p className="text-3xl font-bold text-primary-600 mt-2">
                  ${verificationResult.copayOffice}
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Specialist Copay</p>
                <p className="text-3xl font-bold text-primary-600 mt-2">
                  ${verificationResult.copaySpecialist}
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Deductible Remaining</p>
                <p className="text-3xl font-bold text-secondary-600 mt-2">
                  ${verificationResult.deductibleRemaining}
                </p>
              </div>
            </div>

            {/* Coverage Breakdown */}
            <div className="card">
              <h3 className="text-lg font-bold text-gray-900 mb-6">Coverage Breakdown</h3>
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between mb-2">
                    <p className="font-semibold text-gray-700">Deductible</p>
                    <p className="text-gray-900 font-bold">
                      ${verificationResult.deductibleRemaining} / ${verificationResult.deductible}
                    </p>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-primary-500 h-2 rounded-full"
                      style={{
                        width: `${
                          ((verificationResult.deductible - verificationResult.deductibleRemaining) /
                            verificationResult.deductible) *
                          100
                        }%`,
                      }}
                    ></div>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between mb-2">
                    <p className="font-semibold text-gray-700">Out of Pocket Maximum</p>
                    <p className="text-gray-900 font-bold">
                      ${verificationResult.outOfPocketRemaining} / ${verificationResult.outOfPocketMax}
                    </p>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-secondary-500 h-2 rounded-full"
                      style={{
                        width: `${
                          ((verificationResult.outOfPocketMax -
                            verificationResult.outOfPocketRemaining) /
                            verificationResult.outOfPocketMax) *
                          100
                        }%`,
                      }}
                    ></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Coverage Dates */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="card">
                <p className="text-gray-600 text-sm">Coverage Start Date</p>
                <p className="text-2xl font-bold text-gray-900 mt-2">
                  {new Date(verificationResult.coverageStartDate).toLocaleDateString()}
                </p>
              </div>
              <div className="card">
                <p className="text-gray-600 text-sm">Coverage End Date</p>
                <p className="text-2xl font-bold text-gray-900 mt-2">
                  {new Date(verificationResult.coverageEndDate).toLocaleDateString()}
                </p>
              </div>
            </div>

            {/* Notes */}
            {verificationResult.notes && (
              <div className="card bg-blue-50">
                <p className="text-sm text-gray-600 mb-2">Verification Notes</p>
                <p className="text-gray-900">{verificationResult.notes}</p>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3">
              <button className="btn-primary">📋 Create Claim</button>
              <button className="btn-outline">📥 Download Verification</button>
              <button className="btn-outline">🔄 Re-verify</button>
            </div>
          </div>
        )}

        {/* Recent Verifications */}
        {verifications.length > 0 && (
          <div className="card">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Recent Verifications</h3>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Status</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Date</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Deductible Remaining</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">OOP Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {verifications.map((verification, idx) => (
                    <tr key={idx} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4">
                        <span
                          className={`badge inline-block ${statusColors[verification.status]}`}
                        >
                          {getStatusIcon(verification.status)} {verification.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-gray-600">
                        {new Date(verification.verificationDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 font-semibold text-gray-900">
                        ${verification.deductibleRemaining}
                      </td>
                      <td className="py-3 px-4 font-semibold text-gray-900">
                        ${verification.outOfPocketRemaining}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
