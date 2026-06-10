import { NextResponse } from "next/server";

// Mock invoices database
let mockInvoices = [
  {
    id: "inv_001",
    appointmentId: "apt_002",
    patientId: "patient_1",
    patientName: "John Doe",
    doctorId: "doctor_1",
    doctorName: "Dr. Sarah Smith",
    amount: 250.0,
    status: "paid",
    createdAt: "2025-04-15",
    dueDate: "2025-05-15",
    description: "Consultation - Flu Symptoms",
    invoiceNumber: "INV-2025-001",
  },
  {
    id: "inv_002",
    appointmentId: "apt_001",
    patientId: "patient_1",
    patientName: "John Doe",
    doctorId: "doctor_1",
    doctorName: "Dr. Sarah Smith",
    amount: 150.0,
    status: "pending",
    createdAt: "2025-05-13",
    dueDate: "2025-06-13",
    description: "Consultation - Annual Checkup",
    invoiceNumber: "INV-2025-002",
  },
];

// Get all invoices with filters
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const patientId = searchParams.get("patientId");
    const status = searchParams.get("status");
    const doctorId = searchParams.get("doctorId");

    let filtered = [...mockInvoices];

    if (patientId) {
      filtered = filtered.filter((inv) => inv.patientId === patientId);
    }
    if (status) {
      filtered = filtered.filter((inv) => inv.status === status);
    }
    if (doctorId) {
      filtered = filtered.filter((inv) => inv.doctorId === doctorId);
    }

    return NextResponse.json({
      success: true,
      data: filtered,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch invoices" },
      { status: 500 },
    );
  }
}

// Create invoice
export async function POST(request) {
  try {
    const invoiceData = await request.json();

    const requiredFields = ["appointmentId", "patientId", "amount"];
    for (const field of requiredFields) {
      if (!invoiceData[field]) {
        return NextResponse.json(
          { error: `${field} is required` },
          { status: 400 },
        );
      }
    }

    const newInvoice = {
      id: `inv_${Date.now()}`,
      invoiceNumber: `INV-${new Date().getFullYear()}-${String(mockInvoices.length + 1).padStart(3, "0")}`,
      status: "pending",
      createdAt: new Date().toISOString().split("T")[0],
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split("T")[0],
      ...invoiceData,
    };

    mockInvoices.push(newInvoice);

    return NextResponse.json({
      success: true,
      data: newInvoice,
      message: "Invoice created successfully",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to create invoice" },
      { status: 500 },
    );
  }
}
