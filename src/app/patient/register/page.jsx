'use client';

import DashboardLayout from '@/components/DashboardLayout';
import PatientForm from '@/components/PatientForm';
import { ROLES } from '@/lib/constants';
import { useState } from 'react';
import toast from 'react-hot-toast';

/**
 * Patient Registration Page
 * 
 * Database Structure (MySQL-ready):
 * TABLE patients (
 *   id INT PRIMARY KEY AUTO_INCREMENT,
 *   user_id INT UNIQUE,
 *   first_name VARCHAR(50) NOT NULL,
 *   last_name VARCHAR(50) NOT NULL,
 *   date_of_birth DATE NOT NULL,
 *   gender ENUM('M', 'F', 'O') NOT NULL,
 *   ssn VARCHAR(11) UNIQUE NOT NULL,
 *   phone VARCHAR(20) NOT NULL,
 *   email VARCHAR(100) NOT NULL,
 *   street_address VARCHAR(100) NOT NULL,
 *   city VARCHAR(50) NOT NULL,
 *   state VARCHAR(2) NOT NULL,
 *   zip_code VARCHAR(10) NOT NULL,
 *   allergies TEXT,
 *   current_medications TEXT,
 *   emergency_contact_name VARCHAR(100),
 *   emergency_contact_phone VARCHAR(20),
 *   emergency_contact_relation VARCHAR(50),
 *   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 *   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 *   FOREIGN KEY (user_id) REFERENCES users(id)
 * )
 */

export default function RegisterPatientPage() {
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (formData) => {
    setIsLoading(true);
    try {
      // TODO: Call backend API
      // const response = await apiRequest.post('/patients', formData);
      
      // Simulate API call
      await new Promise((resolve) => setTimeout(resolve, 1500));
      
      toast.success('Patient registered successfully!');
      // TODO: Redirect to patient dashboard or management page
      // router.push(`/patient/${response.id}`);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to register patient');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <DashboardLayout requiredRoles={[ROLES.ROLE_RECEPTIONIST, ROLES.ROLE_ADMIN]}>
      <div className="space-y-8 max-w-4xl">
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Register New Patient</h1>
          <p className="text-gray-600 mt-2">Complete all fields to register a new patient in the system</p>
        </div>

        <div className="card">
          <PatientForm onSubmit={handleSubmit} isLoading={isLoading} />
        </div>
      </div>
    </DashboardLayout>
  );
}
