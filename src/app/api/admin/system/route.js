import { NextResponse } from "next/server";

// Get all system data (admin access)
export async function GET(request) {
  try {
    // This would typically validate admin role first
    const mockSystemData = {
      totalPatients: 150,
      totalDoctors: 25,
      totalReceptionists: 10,
      totalAppointments: 342,
      pendingInvoices: 45,
      totalRevenue: 125750.0,
      recentActivities: [
        {
          id: "act_001",
          type: "appointment_created",
          description: "New appointment booked - John Doe with Dr. Sarah Smith",
          timestamp: "2025-05-13T10:30:00Z",
        },
        {
          id: "act_002",
          type: "invoice_paid",
          description: "Invoice INV-2025-001 paid by John Doe",
          timestamp: "2025-05-13T09:15:00Z",
        },
        {
          id: "act_003",
          type: "user_registered",
          description: "New doctor registered - Dr. James Wilson",
          timestamp: "2025-05-12T14:45:00Z",
        },
      ],
      systemHealth: {
        uptime: "99.9%",
        activeUsers: 45,
        failedRequests: 2,
      },
    };

    return NextResponse.json({
      success: true,
      data: mockSystemData,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch admin data" },
      { status: 500 },
    );
  }
}

// Update system settings or perform admin actions
export async function POST(request) {
  try {
    const action = request.headers.get("x-admin-action");
    const data = await request.json();

    if (action === "verify_doctor") {
      return NextResponse.json({
        success: true,
        message: "Doctor verified successfully",
        data: { doctorId: data.doctorId, verificationStatus: "approved" },
      });
    }

    if (action === "set_invoice_amount") {
      return NextResponse.json({
        success: true,
        message: "Invoice amount set successfully",
        data: { invoiceId: data.invoiceId, amount: data.amount },
      });
    }

    if (action === "manage_user") {
      return NextResponse.json({
        success: true,
        message: "User updated successfully",
        data: data,
      });
    }

    return NextResponse.json(
      { error: "Unknown admin action" },
      { status: 400 },
    );
  } catch (error) {
    return NextResponse.json({ error: "Admin action failed" }, { status: 500 });
  }
}
