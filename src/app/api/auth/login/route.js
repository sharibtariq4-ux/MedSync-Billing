import { NextResponse } from "next/server";

// Mock user database with different roles
const mockUsers = {
  "patient@medsync.com": {
    id: "patient_1",
    email: "patient@medsync.com",
    password: "password123",
    firstName: "John",
    lastName: "Doe",
    role: "patient",
    phone: "(555) 123-4567",
    profileComplete: true,
  },
  "doctor@medsync.com": {
    id: "doctor_1",
    email: "doctor@medsync.com",
    password: "password123",
    firstName: "Dr. Sarah",
    lastName: "Smith",
    role: "doctor",
    phone: "(555) 234-5678",
    profileComplete: true,
  },
  "receptionist@medsync.com": {
    id: "receptionist_1",
    email: "receptionist@medsync.com",
    password: "password123",
    firstName: "Emma",
    lastName: "Johnson",
    role: "receptionist",
    phone: "(555) 345-6789",
    profileComplete: true,
  },
  "admin@medsync.com": {
    id: "admin_1",
    email: "admin@medsync.com",
    password: "password123",
    firstName: "Admin",
    lastName: "User",
    role: "admin",
    phone: "(555) 456-7890",
    profileComplete: true,
  },
};

export async function POST(request) {
  try {
    const { email, password } = await request.json();

    // Validate input
    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 },
      );
    }

    // Check if user exists
    const user = mockUsers[email];

    if (!user || user.password !== password) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 },
      );
    }

    // Generate mock token
    const token = Buffer.from(
      JSON.stringify({ id: user.id, email: user.email, role: user.role }),
    ).toString("base64");

    // Remove password before sending
    const { password: _, ...userWithoutPassword } = user;

    return NextResponse.json({
      success: true,
      token,
      user: userWithoutPassword,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 500 },
    );
  }
}
