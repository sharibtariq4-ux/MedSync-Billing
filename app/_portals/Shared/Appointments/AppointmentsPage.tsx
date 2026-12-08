// Shared by several portals › Appointments · route /dashboard/appointments
// Page: Patients manage their own visits; staff and doctors work the schedule.
"use client";

import { useAuth } from "@/app/lib/auth/AuthProvider";
import PatientAppointments from "@/app/_portals/Shared/Appointments/PatientAppointments";
import StaffSchedule from "@/app/_portals/Shared/Appointments/StaffSchedule";

/** Patients manage their own visits; staff and doctors work the schedule. */
export default function AppointmentsPage() {
  const { user } = useAuth();
  return user.role === "PATIENT" ? <PatientAppointments /> : <StaffSchedule />;
}
