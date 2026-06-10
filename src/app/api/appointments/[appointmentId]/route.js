import { NextResponse } from "next/server";

// Mock appointments database
const mockAppointments = [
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
];

let appointmentsData = [...mockAppointments];

// Get specific appointment
export async function GET(request, { params }) {
  try {
    const { appointmentId } = params;
    const appointment = appointmentsData.find(
      (apt) => apt.id === appointmentId,
    );

    if (!appointment) {
      return NextResponse.json(
        { error: "Appointment not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, data: appointment });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch appointment" },
      { status: 500 },
    );
  }
}

// Update appointment
export async function PUT(request, { params }) {
  try {
    const { appointmentId } = params;
    const updateData = await request.json();

    const appointmentIndex = appointmentsData.findIndex(
      (apt) => apt.id === appointmentId,
    );

    if (appointmentIndex === -1) {
      return NextResponse.json(
        { error: "Appointment not found" },
        { status: 404 },
      );
    }

    // Only allow receptionist to update specific fields
    const allowedFields = [
      "date",
      "time",
      "patientName",
      "doctorName",
      "status",
    ];
    const filteredUpdate = {};

    Object.keys(updateData).forEach((key) => {
      if (allowedFields.includes(key)) {
        filteredUpdate[key] = updateData[key];
      }
    });

    appointmentsData[appointmentIndex] = {
      ...appointmentsData[appointmentIndex],
      ...filteredUpdate,
    };

    return NextResponse.json({
      success: true,
      data: appointmentsData[appointmentIndex],
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to update appointment" },
      { status: 500 },
    );
  }
}

// Delete appointment
export async function DELETE(request, { params }) {
  try {
    const { appointmentId } = params;

    const index = appointmentsData.findIndex((apt) => apt.id === appointmentId);

    if (index === -1) {
      return NextResponse.json(
        { error: "Appointment not found" },
        { status: 404 },
      );
    }

    const deletedAppointment = appointmentsData[index];
    appointmentsData = appointmentsData.filter(
      (apt) => apt.id !== appointmentId,
    );

    return NextResponse.json({
      success: true,
      message: "Appointment deleted successfully",
      data: deletedAppointment,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to delete appointment" },
      { status: 500 },
    );
  }
}
