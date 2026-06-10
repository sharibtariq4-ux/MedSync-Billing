"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/hooks/useAuth";
import { ROLES } from "@/lib/constants";
import axios from "axios";
import toast from "react-hot-toast";
import {
  Calendar,
  Clock,
  Edit2,
  Check,
  X,
  LogOut,
  MessageSquare,
  Phone,
} from "lucide-react";

export default function ReceptionistDashboardPage() {
  const { user } = useAuth();

  const todayStats = [
    { label: "Appointments Today", value: "24", icon: "📅" },
    { label: "New Patients", value: "8", icon: "👥" },
    { label: "Pending Invoices", value: "12", icon: "📄" },
    { label: "Total Collected", value: "$3,450", icon: "💰" },
  ];

  const upcomingAppointments = [
    {
      id: 1,
      patient: "John Smith",
      doctor: "Dr. Sarah Johnson",
      time: "10:00 AM",
      type: "Consultation",
    },
    {
      id: 2,
      patient: "Maria Garcia",
      doctor: "Dr. Michael Chen",
      time: "10:30 AM",
      type: "Follow-up",
    },
    {
      id: 3,
      patient: "Robert Williams",
      doctor: "Dr. Sarah Johnson",
      time: "11:00 AM",
      type: "Procedure",
    },
  ];

  return (
    <DashboardLayout requiredRoles={[ROLES.RECEPTIONIST]}>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900">
            Receptionist Dashboard
          </h1>
          <p className="text-gray-600 mt-2">
            Good morning, {user?.firstName}! Here's what's happening today.
          </p>
        </div>

        {/* Today's Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {todayStats.map((stat, idx) => (
            <div key={idx} className="card hover:shadow-elevation transition">
              <div className="text-4xl mb-4">{stat.icon}</div>
              <p className="text-gray-600 text-sm font-medium">{stat.label}</p>
              <p className="text-3xl font-bold text-gray-900 mt-2">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Main Content */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Upcoming Appointments */}
          <div className="lg:col-span-2 card">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900">
                Upcoming Appointments
              </h2>
              <button className="btn-primary text-sm">+ New Appointment</button>
            </div>
            <div className="space-y-4">
              {upcomingAppointments.map((apt) => (
                <div
                  key={apt.id}
                  className="flex items-center justify-between p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition"
                >
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">{apt.patient}</p>
                    <p className="text-sm text-gray-600">
                      Dr. {apt.doctor.split("Dr. ")[1]}
                    </p>
                    <div className="flex gap-2 mt-2">
                      <span className="badge badge-info text-xs">
                        {apt.type}
                      </span>
                      <span className="text-xs text-gray-500">{apt.time}</span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button className="btn-outline text-sm py-1 px-3">
                      Check-in
                    </button>
                    <button className="btn-outline text-sm py-1 px-3">
                      View
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Tasks */}
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">
              Quick Tasks
            </h2>
            <div className="space-y-3">
              <button className="w-full btn-primary justify-start text-left">
                👤 Register Patient
              </button>
              <button className="w-full btn-outline justify-start text-left">
                📅 Schedule Appointment
              </button>
              <button className="w-full btn-outline justify-start text-left">
                📄 Generate Invoice
              </button>
              <button className="w-full btn-outline justify-start text-left">
                💳 Process Payment
              </button>
            </div>
          </div>
        </div>

        {/* Recent Payments */}
        <div className="card">
          <h2 className="text-xl font-bold text-gray-900 mb-6">
            Recent Payments
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">
                    Patient
                  </th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">
                    Amount
                  </th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">
                    Method
                  </th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">
                    Date
                  </th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    patient: "John Smith",
                    amount: "$150",
                    method: "Card",
                    date: "Today",
                    status: "Completed",
                  },
                  {
                    patient: "Maria Garcia",
                    amount: "$200",
                    method: "Cash",
                    date: "Today",
                    status: "Completed",
                  },
                  {
                    patient: "Robert Williams",
                    amount: "$75",
                    method: "Insurance",
                    date: "Yesterday",
                    status: "Pending",
                  },
                ].map((payment, idx) => (
                  <tr
                    key={idx}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <td className="py-4 px-4 text-sm text-gray-900">
                      {payment.patient}
                    </td>
                    <td className="py-4 px-4 text-sm font-semibold text-gray-900">
                      {payment.amount}
                    </td>
                    <td className="py-4 px-4 text-sm text-gray-600">
                      {payment.method}
                    </td>
                    <td className="py-4 px-4 text-sm text-gray-600">
                      {payment.date}
                    </td>
                    <td className="py-4 px-4 text-sm">
                      <span
                        className={`badge ${payment.status === "Completed" ? "badge-success" : "badge-warning"}`}
                      >
                        {payment.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
