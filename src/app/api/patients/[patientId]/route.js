import { NextResponse } from "next/server";

// Mock patient profiles database
const mockPatientProfiles = {
  patient_1: {
    userId: "patient_1",
    fullName: "John Doe",
    dob: "1990-05-15",
    phone: "(555) 123-4567",
    email: "patient@medsync.com",
    address: "123 Main St, Boston, MA 02101",
    insuranceStatus: "insured",
    insuranceCompany: "Blue Cross Blue Shield",
    memberId: "BCH7891234567",
    policyNumber: "POL-2024-001",
    groupNumber: "GRP-2024-001",
    policyHolder: "John Doe",
    relationship: "Self",
    insuranceStart: "2024-01-01",
    insuranceExpiry: "2025-12-31",
    insuranceCardFront: null,
    insuranceCardBack: null,
  },
};

// Mock appointments
const mockAppointments = [
  {
    id: "apt_001",
    patientId: "patient_1",
    doctorId: "doctor_1",
    receptionistId: "receptionist_1",
    date: "2025-05-20",
    time: "10:00 AM",
    status: "scheduled",
    reasonForVisit: "Annual Checkup",
    isFollowUp: false,
    createdAt: "2025-05-13",
  },
  {
    id: "apt_002",
    patientId: "patient_1",
    doctorId: "doctor_1",
    receptionistId: "receptionist_1",
    date: "2025-04-15",
    time: "02:30 PM",
    status: "completed",
    reasonForVisit: "Flu Symptoms",
    isFollowUp: false,
    createdAt: "2025-04-10",
  },
];

// Mock invoices
const mockInvoices = [
  {
    id: "inv_001",
    appointmentId: "apt_002",
    patientId: "patient_1",
    amount: 250.0,
    status: "paid",
    createdAt: "2025-04-15",
  },
];

// Get patient profile
export async function GET(request, { params }) {
  try {
    const { patientId } = params;
    const profile = mockPatientProfiles[patientId];

    if (!profile) {
      return NextResponse.json(
        { error: "Patient profile not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, data: profile });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch patient profile" },
      { status: 500 },
    );
  }
}

// Update patient profile
export async function PUT(request, { params }) {
  try {
    const { patientId } = params;
    const updateData = await request.json();

    if (!mockPatientProfiles[patientId]) {
      return NextResponse.json(
        { error: "Patient profile not found" },
        { status: 404 },
      );
    }

    // Update the profile
    mockPatientProfiles[patientId] = {
      ...mockPatientProfiles[patientId],
      ...updateData,
    };

    return NextResponse.json({
      success: true,
      data: mockPatientProfiles[patientId],
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to update patient profile" },
      { status: 500 },
    );
  }
}
