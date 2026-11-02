
/**
 * Sample patients kept in this browser for the Claims preview page only.
 * Real patient records come from the patients API; Stage 6 removes this file.
 */
export type Patient = {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  sex: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  status: "Active" | "Inactive";
  insuranceCompany: string;
  memberId: string;
  groupNumber: string;
  policyHolder: string;
  policyHolderRelationship: string;
  policyStartDate: string;
  policyEndDate: string;
  medicalHistory: string;
  allergies: string;
  medications: string;
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactPhone: string;
  createdAt: string;
};

const STORAGE_KEY = "medsync-patients";

export const initialPatients: Patient[] = [
  {
    id: "PAT-1001",
    firstName: "Olivia",
    lastName: "Bennett",
    dateOfBirth: "1988-04-12",
    sex: "Female",
    phone: "(212) 555-0101",
    email: "olivia.bennett@example.com",
    address: "125 Madison Avenue",
    city: "New York",
    state: "NY",
    zipCode: "10016",
    status: "Active",
    insuranceCompany: "Blue Cross Blue Shield",
    memberId: "DEMO-BCBS-1001",
    groupNumber: "GRP-2001",
    policyHolder: "Olivia Bennett",
    policyHolderRelationship: "Self",
    policyStartDate: "2026-01-01",
    policyEndDate: "2026-12-31",
    medicalHistory: "Demo record — verify clinical information.",
    allergies: "Not documented",
    medications: "Not documented",
    emergencyContactName: "James Bennett",
    emergencyContactRelationship: "Spouse",
    emergencyContactPhone: "(212) 555-0102",
    createdAt: "2026-10-01",
  },
  {
    id: "PAT-1002",
    firstName: "Noah",
    lastName: "Williams",
    dateOfBirth: "1975-09-23",
    sex: "Male",
    phone: "(312) 555-0103",
    email: "noah.williams@example.com",
    address: "88 Lake Street",
    city: "Chicago",
    state: "IL",
    zipCode: "60601",
    status: "Active",
    insuranceCompany: "Aetna",
    memberId: "DEMO-AETNA-1002",
    groupNumber: "GRP-2002",
    policyHolder: "Noah Williams",
    policyHolderRelationship: "Self",
    policyStartDate: "2026-01-01",
    policyEndDate: "2026-12-31",
    medicalHistory: "Demo record — verify clinical information.",
    allergies: "Not documented",
    medications: "Not documented",
    emergencyContactName: "",
    emergencyContactRelationship: "",
    emergencyContactPhone: "",
    createdAt: "2026-10-03",
  },
  {
    id: "PAT-1003",
    firstName: "Sophia",
    lastName: "Martinez",
    dateOfBirth: "1994-02-08",
    sex: "Female",
    phone: "(713) 555-0104",
    email: "sophia.martinez@example.com",
    address: "410 Main Street",
    city: "Houston",
    state: "TX",
    zipCode: "77002",
    status: "Active",
    insuranceCompany: "UnitedHealthcare",
    memberId: "DEMO-UHC-1003",
    groupNumber: "GRP-2003",
    policyHolder: "Sophia Martinez",
    policyHolderRelationship: "Self",
    policyStartDate: "",
    policyEndDate: "",
    medicalHistory: "Demo record — verify clinical information.",
    allergies: "Not documented",
    medications: "Not documented",
    emergencyContactName: "",
    emergencyContactRelationship: "",
    emergencyContactPhone: "",
    createdAt: "2026-10-05",
  },
];

export function loadPatients(): Patient[] {
  if (typeof window === "undefined") return initialPatients;

  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (stored === null) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initialPatients));
      return initialPatients;
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? (parsed as Patient[]) : initialPatients;
  } catch {
    return initialPatients;
  }
}

export function savePatients(patients: Patient[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(patients));
}

export function createPatientId(patients: Patient[]) {
  const numbers = patients
    .map((patient) => Number(patient.id.replace("PAT-", "")))
    .filter(Number.isFinite);

  return `PAT-${Math.max(1000, ...numbers) + 1}`;
}
