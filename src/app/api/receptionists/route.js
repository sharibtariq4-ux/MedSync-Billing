import { NextResponse } from "next/server";

// Mock receptionists database
let mockReceptionists = [
  {
    id: "receptionist_1",
    userId: "receptionist_1",
    fullName: "Emma Johnson",
    employeeId: "EMP-2024-001",
    phone: "(555) 345-6789",
    email: "receptionist@medsync.com",
    address: "456 Oak St, Boston, MA 02101",
    cnic: "AB-123456789-0",
    dob: "1995-03-20",
    gender: "Female",
    joiningDate: "2023-01-15",
    workShift: "Morning (8:00 AM - 4:00 PM)",
    department: "Reception",
    assignedDoctors: ["doctor_1", "doctor_2"],
    clinic: "Boston Medical Center",
    branchLocation: "Downtown Boston",
    emergencyContact: "(555) 987-6543",
    profileComplete: true,
    status: "active",
  },
];

// Get all receptionists
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const clinic = searchParams.get("clinic");

    let filtered = [...mockReceptionists];

    if (clinic) {
      filtered = filtered.filter((rec) => rec.clinic === clinic);
    }

    return NextResponse.json({
      success: true,
      data: filtered,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch receptionists" },
      { status: 500 },
    );
  }
}

// Create receptionist profile
export async function POST(request) {
  try {
    const receptionistData = await request.json();

    const newReceptionist = {
      id: `receptionist_${Date.now()}`,
      userId: receptionistData.userId,
      profileComplete: false,
      status: "active",
      assignedDoctors: [],
      ...receptionistData,
    };

    mockReceptionists.push(newReceptionist);

    return NextResponse.json({
      success: true,
      data: newReceptionist,
      message: "Receptionist profile created successfully",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to create receptionist profile" },
      { status: 500 },
    );
  }
}
