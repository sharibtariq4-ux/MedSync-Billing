import { NextResponse } from "next/server";

// Mock appointments database - persistent across requests
let mockAppointments = [
  {
    id: "apt_001",
    patientId: "patient_1",
    patientName: "John Doe",
    doctorId: "doctor_1",
    doctorName: "Dr. Sarah Smith",
    receptionistId: "receptionist_1",
    date: "2025-05-20",
    time: "10:00 AM",
    status: "scheduled",
    reasonForVisit: "Annual Checkup",
    isFollowUp: false,
    department: "General Medicine",
    createdAt: "2025-05-13",
  },
  {
    id: "apt_002",
    patientId: "patient_1",
    patientName: "John Doe",
    doctorId: "doctor_1",
    doctorName: "Dr. Sarah Smith",
    receptionistId: "receptionist_1",
    date: "2025-04-15",
    time: "02:30 PM",
    status: "completed",
    reasonForVisit: "Flu Symptoms",
    isFollowUp: false,
    department: "General Medicine",
    createdAt: "2025-04-10",
  },
];

// Get all appointments (with filters)
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId");
    const doctorId = searchParams.get("doctorId");
    const receptionistId = searchParams.get("receptionistId");
    const status = searchParams.get("status");

    let filtered = [...mockAppointments];

    if (patientId) {
      filtered = filtered.filter((apt) => apt.patientId === patientId);
    }
    if (doctorId) {
      filtered = filtered.filter((apt) => apt.doctorId === doctorId);
    }
    if (receptionistId) {
      filtered = filtered.filter(
        (apt) => apt.receptionistId === receptionistId,
      );
    }
    if (status) {
      filtered = filtered.filter((apt) => apt.status === status);
    }

    return NextResponse.json({
      success: true,
      data: filtered,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch appointments" },
      { status: 500 },
    );
  }
}

// Create appointment
export async function POST(request) {
  try {
    const appointmentData = await request.json();

    // Validate required fields
    const requiredFields = [
      "patientId",
      "patientName",
      "doctorId",
      "doctorName",
      "date",
      "time",
      "reasonForVisit",
    ];

    for (const field of requiredFields) {
      if (!appointmentData[field]) {
        return NextResponse.json(
          { error: `${field} is required` },
          { status: 400 },
        );
      }
    }

    // Create new appointment
    const newAppointment = {
      id: `apt_${Date.now()}`,
      receptionistId: "receptionist_1", // Default assignment
      status: "scheduled",
      isFollowUp: appointmentData.isFollowUp || false,
      department: appointmentData.department || "General Medicine",
      createdAt: new Date().toISOString().split("T")[0],
      ...appointmentData,
    };

    mockAppointments.push(newAppointment);

    return NextResponse.json({
      success: true,
      data: newAppointment,
      message: "Appointment created successfully",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to create appointment" },
      { status: 500 },
    );
  }
}
