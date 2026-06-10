// Constants for the entire application
export const ROLES = {
  ADMIN: 'admin',
  RECEPTIONIST: 'receptionist',
  DOCTOR: 'doctor',
  PATIENT: 'patient',
};

export const USER_ROLES = {
  ADMIN: {
    label: 'Administrator',
    description: 'Full system access, user management, financial reports',
    color: 'bg-red-100 text-red-800',
  },
  RECEPTIONIST: {
    label: 'Receptionist',
    description: 'Patient registration, appointments, invoicing',
    color: 'bg-blue-100 text-blue-800',
  },
  DOCTOR: {
    label: 'Doctor',
    description: 'Patient history, prescriptions, medical notes, MedBot',
    color: 'bg-green-100 text-green-800',
  },
  PATIENT: {
    label: 'Patient',
    description: 'View bills, reports, book appointments',
    color: 'bg-purple-100 text-purple-800',
  },
};

export const CLAIM_STATUS = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  DENIED: 'denied',
  RESUBMITTED: 'resubmitted',
  PAID: 'paid',
};

export const CLAIM_COLORS = {
  draft: { bg: 'bg-gray-100', text: 'text-gray-800', label: 'Draft' },
  submitted: { bg: 'bg-blue-100', text: 'text-blue-800', label: 'Submitted' },
  pending: { bg: 'bg-yellow-100', text: 'text-yellow-800', label: 'Pending' },
  approved: { bg: 'bg-green-100', text: 'text-green-800', label: 'Approved' },
  rejected: { bg: 'bg-orange-100', text: 'text-orange-800', label: 'Rejected' },
  denied: { bg: 'bg-red-100', text: 'text-red-800', label: 'Denied' },
  resubmitted: { bg: 'bg-indigo-100', text: 'text-indigo-800', label: 'Resubmitted' },
  paid: { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Paid' },
};

export const APPOINTMENT_STATUS = {
  SCHEDULED: 'scheduled',
  CONFIRMED: 'confirmed',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  RESCHEDULED: 'rescheduled',
};

export const INSURANCE_TYPES = {
  MEDICARE: 'Medicare',
  MEDICAID: 'Medicaid',
  PRIVATE: 'Private Insurance',
  SELF_PAY: 'Self Pay',
  WORKERS_COMP: 'Workers Compensation',
};

export const APPOINTMENT_TYPES = {
  CONSULTATION: 'Consultation',
  FOLLOW_UP: 'Follow-up',
  PROCEDURE: 'Procedure',
  DIAGNOSTIC: 'Diagnostic',
  URGENT: 'Urgent Care',
};

// Medical Coding Constants
export const MEDICAL_CODES = {
  ICD10_SAMPLES: [
    { code: 'I10', description: 'Essential (primary) hypertension' },
    { code: 'E11.9', description: 'Type 2 diabetes mellitus without complications' },
    { code: 'J44.9', description: 'Chronic obstructive pulmonary disease, unspecified' },
    { code: 'F41.1', description: 'Generalized anxiety disorder' },
    { code: 'M79.3', description: 'Panniculitis, unspecified' },
  ],
  CPT_SAMPLES: [
    { code: '99213', description: 'Office visit, established patient, low complexity' },
    { code: '99214', description: 'Office visit, established patient, moderate complexity' },
    { code: '99215', description: 'Office visit, established patient, high complexity' },
    { code: '71046', description: 'Chest X-ray, 4 views' },
    { code: '80053', description: 'Comprehensive metabolic panel' },
  ],
  HCPCS_SAMPLES: [
    { code: 'E1390', description: 'Continuous positive airway pressure (CPAP) device' },
    { code: 'J1100', description: 'Injection, dexamethasone sodium phosphate' },
    { code: 'K0561', description: 'Fully enclosed wheelchair, pediatric' },
  ],
};

// Invoice/Payment Constants
export const PAYMENT_METHODS = {
  CASH: 'Cash',
  CHECK: 'Check',
  CREDIT_CARD: 'Credit Card',
  DEBIT_CARD: 'Debit Card',
  ACH: 'ACH Transfer',
  INSURANCE: 'Insurance Payment',
};

export const PAYMENT_STATUS = {
  PENDING: 'pending',
  PARTIALLY_PAID: 'partially_paid',
  PAID: 'paid',
  OVERDUE: 'overdue',
  CANCELLED: 'cancelled',
};

// Navigation Routes
export const ROUTES = {
  // Public
  LOGIN: '/login',
  SIGNUP: '/signup',
  
  // Admin
  ADMIN_DASHBOARD: '/admin/dashboard',
  ADMIN_USERS: '/admin/users',
  ADMIN_PATIENTS: '/admin/patients',
  ADMIN_REPORTS: '/admin/reports',
  ADMIN_SETTINGS: '/admin/settings',
  ADMIN_AUDIT: '/admin/audit-logs',
  
  // Receptionist
  RECEPTIONIST_DASHBOARD: '/receptionist/dashboard',
  RECEPTIONIST_PATIENTS: '/receptionist/patients',
  RECEPTIONIST_APPOINTMENTS: '/receptionist/appointments',
  RECEPTIONIST_BILLING: '/receptionist/billing',
  
  // Doctor
  DOCTOR_DASHBOARD: '/doctor/dashboard',
  DOCTOR_PATIENTS: '/doctor/patients',
  DOCTOR_APPOINTMENTS: '/doctor/appointments',
  DOCTOR_PRESCRIPTIONS: '/doctor/prescriptions',
  DOCTOR_MEDBOT: '/doctor/medbot',
  
  // Patient
  PATIENT_DASHBOARD: '/patient/dashboard',
  PATIENT_BILLS: '/patient/bills',
  PATIENT_APPOINTMENTS: '/patient/appointments',
  PATIENT_MEDBOT: '/patient/medbot',
  PATIENT_REPORTS: '/patient/reports',
  
  // Shared
  PROFILE: '/profile',
  SETTINGS: '/settings',
};

// API Endpoints
export const API_ENDPOINTS = {
  AUTH: {
    LOGIN: '/api/auth/login',
    LOGOUT: '/api/auth/logout',
    REGISTER: '/api/auth/register',
    REFRESH: '/api/auth/refresh',
    VERIFY: '/api/auth/verify',
  },
  PATIENTS: '/api/patients',
  APPOINTMENTS: '/api/appointments',
  CLAIMS: '/api/claims',
  INVOICES: '/api/invoices',
  PAYMENTS: '/api/payments',
  USERS: '/api/users',
  CHATBOT: '/api/chatbot',
  REPORTS: '/api/reports',
};

// Toast/Alert Types
export const ALERT_TYPES = {
  SUCCESS: 'success',
  ERROR: 'error',
  WARNING: 'warning',
  INFO: 'info',
};

// Pagination
export const PAGINATION = {
  DEFAULT_PAGE_SIZE: 10,
  MAX_PAGE_SIZE: 100,
};

// Timeouts (in milliseconds)
export const TIMEOUTS = {
  AUTH_TOKEN_REFRESH: 14 * 60 * 1000, // 14 minutes
  SESSION_TIMEOUT: 30 * 60 * 1000, // 30 minutes
  API_TIMEOUT: 30 * 1000, // 30 seconds
};
