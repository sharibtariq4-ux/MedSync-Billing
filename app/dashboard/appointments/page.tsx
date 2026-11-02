"use client";

import { useAuth } from "../../lib/auth/AuthProvider";
import PatientAppointments from "./PatientAppointments";
import StaffSchedule from "./StaffSchedule";

/** Patients manage their own visits; staff and doctors work the schedule. */
export default function AppointmentsPage() {
  const { user } = useAuth();
  return user.role === "PATIENT" ? <PatientAppointments /> : <StaffSchedule />;
}
