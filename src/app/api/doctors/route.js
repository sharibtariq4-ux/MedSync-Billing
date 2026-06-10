import { NextResponse } from "next/server";

// Mock doctors database
const mockDoctors = [
  {
    id: "doctor_1",
    userId: "doctor_1",
    fullName: "Dr. Sarah Smith",
    specialization: "General Medicine",
    qualification: "MD",
    phone: "(555) 234-5678",
    email: "doctor@medsync.com",
    clinic: "Boston Medical Center",
    clinicAddress: "100 Medical Way, Boston, MA 02101",
    licenseNumber: "MA-MD-12345",
    npiNumber: "1234567890",
    taxId: "98-7654321",
    deaNumber: "BS1234567",
    upin: null,
    consultationFee: 150.0,
    procedureCharges: 500.0,
    followupCharges: 75.0,
    availableDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    timeSlots: [
      "9:00 AM",
      "10:00 AM",
      "11:00 AM",
      "2:00 PM",
      "3:00 PM",
      "4:00 PM",
    ],
    shiftTiming: "9:00 AM - 5:00 PM",
    insurancePlans: ["Blue Cross", "Aetna", "United Healthcare"],
    networkStatus: "In-Network",
    credentials: [],
    verificationStatus: "approved",
    profileComplete: true,
  },
  {
    id: "doctor_2",
    userId: "doctor_2",
    fullName: "Dr. James Wilson",
    specialization: "Cardiology",
    qualification: "MD, Board Certified",
    phone: "(555) 345-6789",
    email: "james.wilson@medsync.com",
    clinic: "Boston Medical Center",
    clinicAddress: "100 Medical Way, Boston, MA 02101",
    licenseNumber: "MA-MD-12346",
    npiNumber: "1234567891",
    taxId: "98-7654322",
    deaNumber: "BS1234568",
    upin: null,
    consultationFee: 200.0,
    procedureCharges: 1000.0,
    followupCharges: 100.0,
    availableDays: ["Monday", "Tuesday", "Thursday", "Friday"],
    timeSlots: ["10:00 AM", "11:00 AM", "1:00 PM", "2:00 PM", "3:00 PM"],
    shiftTiming: "10:00 AM - 4:00 PM",
    insurancePlans: ["Blue Cross", "Aetna", "Harvard Pilgrim"],
    networkStatus: "In-Network",
    credentials: [],
    verificationStatus: "approved",
    profileComplete: true,
  },
];

// Get all doctors
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const specialization = searchParams.get("specialization");

    let filtered = [...mockDoctors];

    if (specialization) {
      filtered = filtered.filter(
        (doc) =>
          doc.specialization.toLowerCase() === specialization.toLowerCase(),
      );
    }

    return NextResponse.json({
      success: true,
      data: filtered,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch doctors" },
      { status: 500 },
    );
  }
}

// Create doctor profile
export async function POST(request) {
  try {
    const doctorData = await request.json();

    const newDoctor = {
      id: `doctor_${Date.now()}`,
      userId: doctorData.userId,
      verificationStatus: "pending",
      profileComplete: false,
      credentials: [],
      ...doctorData,
    };

    mockDoctors.push(newDoctor);

    return NextResponse.json({
      success: true,
      data: newDoctor,
      message: "Doctor profile created successfully",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to create doctor profile" },
      { status: 500 },
    );
  }
}
