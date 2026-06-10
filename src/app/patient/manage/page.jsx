'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { ROLES } from '@/lib/constants';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';

/**
 * Patient Management Page (List/Directory)
 * Accessible by: Admin, Receptionist
 * 
 * Features:
 * - View all patients
 * - Search & filter patients
 * - Sort by name, registration date, etc.
 * - Quick actions (view, edit, delete)
 * - Pagination
 */

export default function ManagePatientsPage() {
  const [patients, setPatients] = useState([]);
  const [filteredPatients, setFilteredPatients] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  const itemsPerPage = 10;

  // Mock patient data
  const mockPatients = [
    {
      id: 1,
      firstName: 'John',
      lastName: 'Doe',
      email: 'john.doe@email.com',
      phone: '(555) 123-4567',
      dateOfBirth: '1985-06-15',
      ssn: '123-45-6789',
      registeredDate: '2026-01-10',
      insuranceProvider: 'Blue Cross',
      status: 'Active',
    },
    {
      id: 2,
      firstName: 'Jane',
      lastName: 'Smith',
      email: 'jane.smith@email.com',
      phone: '(555) 234-5678',
      dateOfBirth: '1992-03-22',
      ssn: '234-56-7890',
      registeredDate: '2026-02-05',
      insuranceProvider: 'Aetna',
      status: 'Active',
    },
    {
      id: 3,
      firstName: 'Robert',
      lastName: 'Johnson',
      email: 'robert.j@email.com',
      phone: '(555) 345-6789',
      dateOfBirth: '1978-11-30',
      ssn: '345-67-8901',
      registeredDate: '2026-01-20',
      insuranceProvider: 'United Healthcare',
      status: 'Active',
    },
  ];

  useEffect(() => {
    // Simulate loading patients
    setIsLoading(true);
    setTimeout(() => {
      setPatients(mockPatients);
      setIsLoading(false);
    }, 1000);
  }, []);

  useEffect(() => {
    let filtered = patients;

    // Search filter
    if (searchQuery.trim()) {
      filtered = filtered.filter(
        (p) =>
          p.firstName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.lastName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.phone.includes(searchQuery)
      );
    }

    // Sort
    if (sortBy === 'name') {
      filtered.sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
    } else if (sortBy === 'recent') {
      filtered.sort((a, b) => new Date(b.registeredDate) - new Date(a.registeredDate));
    }

    setFilteredPatients(filtered);
    setCurrentPage(1);
  }, [patients, searchQuery, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredPatients.length / itemsPerPage);
  const startIdx = (currentPage - 1) * itemsPerPage;
  const paginatedPatients = filteredPatients.slice(startIdx, startIdx + itemsPerPage);

  const handleDelete = (id) => {
    if (confirm('Are you sure you want to delete this patient?')) {
      setPatients((prev) => prev.filter((p) => p.id !== id));
      toast.success('Patient deleted');
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout requiredRoles={[ROLES.ROLE_ADMIN, ROLES.ROLE_RECEPTIONIST]}>
        <div className="flex items-center justify-center h-96">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500"></div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_ADMIN, ROLES.ROLE_RECEPTIONIST]}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-gray-900">Patient Management</h1>
            <p className="text-gray-600 mt-2">
              Total Patients: <span className="font-bold text-primary-600">{filteredPatients.length}</span>
            </p>
          </div>
          <Link href="/patient/register" className="btn-primary">
            + Register Patient
          </Link>
        </div>

        {/* Filters */}
        <div className="card">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Search</label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email, or phone..."
                className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Sort By</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
              >
                <option value="name">Name (A-Z)</option>
                <option value="recent">Most Recent</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSortBy('name');
                }}
                className="btn-outline w-full"
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>

        {/* Patients Table */}
        {paginatedPatients.length === 0 ? (
          <div className="card text-center py-12">
            <p className="text-gray-600 mb-4">No patients found</p>
            <Link href="/patient/register" className="btn-primary inline-block">
              Register First Patient
            </Link>
          </div>
        ) : (
          <>
            <div className="card overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Patient Name</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Email</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Phone</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Insurance</th>
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Registered</th>
                    <th className="text-center py-3 px-4 font-semibold text-gray-700">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPatients.map((patient) => (
                    <tr key={patient.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-gray-900">
                          {patient.firstName} {patient.lastName}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-gray-600">{patient.email}</td>
                      <td className="py-3 px-4 text-gray-600">{patient.phone}</td>
                      <td className="py-3 px-4">
                        <span className="badge badge-default">{patient.insuranceProvider}</span>
                      </td>
                      <td className="py-3 px-4 text-gray-600">
                        {new Date(patient.registeredDate).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <Link
                            href={`/patient/${patient.id}`}
                            className="text-primary-600 hover:text-primary-900 font-semibold"
                          >
                            View
                          </Link>
                          <button
                            onClick={() => handleDelete(patient.id)}
                            className="text-red-600 hover:text-red-900 font-semibold"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="btn-outline px-3 py-2 disabled:opacity-50"
                >
                  Previous
                </button>
                <div className="flex gap-2">
                  {Array.from({ length: totalPages }, (_, i) => (
                    <button
                      key={i + 1}
                      onClick={() => setCurrentPage(i + 1)}
                      className={`px-3 py-2 rounded-lg font-semibold ${
                        currentPage === i + 1
                          ? 'bg-primary-500 text-white'
                          : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                      }`}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="btn-outline px-3 py-2 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
