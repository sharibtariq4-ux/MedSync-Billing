"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import toast from "react-hot-toast";
import axios from "axios";
import {
  Calendar,
  Phone,
  Mail,
  MapPin,
  User,
  Clock,
  FileText,
} from "lucide-react";

export default function AppointmentBookingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [showInsuranceForm, setShowInsuranceForm] = useState(false);

  const [formData, setFormData] = useState({
    // Basic Information
    fullName: "",
    dob: "",
    phone: "",
    email: "",
    address: "",
    preferredDoctor: "",
    specialization: "",
    reasonForVisit: "",
    preferredDate: "",
    preferredTime: "",
    appointmentType: "new",
    insuranceStatus: "self-pay",

    // Insurance Information
    insuranceCompany: "",
    insuranceId: "",
    policyNumber: "",
    groupNumber: "",
    policyHolder: "",
    relationship: "",
    insuranceStart: "",
    insuranceExpiry: "",

    // Verification
    referralNumber: "",
    preAuthorizationNumber: "",
    copay: "",
    deductible: "",
  });

  const [doctors, setDoctors] = useState([
    {
      id: "doctor_1",
      name: "Dr. Sarah Smith",
      specialization: "General Medicine",
      fee: "$150",
    },
    {
      id: "doctor_2",
      name: "Dr. James Wilson",
      specialization: "Cardiology",
      fee: "$200",
    },
  ]);

  const [specializations] = useState([
    "General Medicine",
    "Cardiology",
    "Dermatology",
    "Orthopedics",
    "Pediatrics",
    "Psychiatry",
  ]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const validateStep = () => {
    if (step === 1) {
      const required = ["fullName", "dob", "phone", "email", "address"];
      for (let field of required) {
        if (!formData[field]) {
          toast.error(`${field} is required`);
          return false;
        }
      }
    } else if (step === 2) {
      if (
        !formData.preferredDoctor ||
        !formData.specialization ||
        !formData.reasonForVisit
      ) {
        toast.error(
          "Doctor, specialization, and reason for visit are required",
        );
        return false;
      }
    } else if (step === 3) {
      if (!formData.preferredDate || !formData.preferredTime) {
        toast.error("Preferred date and time are required");
        return false;
      }
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep()) {
      setStep(step + 1);
    }
  };

  const handlePrevStep = () => {
    if (step > 1) setStep(step - 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      // Validate insurance if selected
      if (formData.insuranceStatus === "insured" && !showInsuranceForm) {
        setShowInsuranceForm(true);
        setIsLoading(false);
        return;
      }

      // Get doctor name from selection
      const selectedDoctor = doctors.find(
        (doc) => doc.id === formData.preferredDoctor,
      );

      // Prepare appointment data
      const appointmentData = {
        patientId: user?.id,
        patientName: formData.fullName,
        doctorId: formData.preferredDoctor,
        doctorName: selectedDoctor?.name,
        date: formData.preferredDate,
        time: formData.preferredTime,
        reasonForVisit: formData.reasonForVisit,
        isFollowUp: formData.appointmentType === "followup",
        department: formData.specialization,
        insuranceStatus: formData.insuranceStatus,
      };

      // Create appointment
      const response = await axios.post("/api/appointments", appointmentData);

      if (response.data.success) {
        toast.success("Appointment booked successfully!");

        // Store appointment in local history
        const appointments = JSON.parse(
          localStorage.getItem("appointmentHistory") || "[]",
        );
        appointments.push({
          ...appointmentData,
          id: response.data.data.id,
          bookedAt: new Date().toISOString(),
        });
        localStorage.setItem(
          "appointmentHistory",
          JSON.stringify(appointments),
        );

        // Redirect to dashboard
        setTimeout(() => {
          router.push("/patient/dashboard");
        }, 1500);
      }
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to book appointment");
    } finally {
      setIsLoading(false);
    }
  };

  if (!user) {
    return (
      <div className="text-center py-12">
        Please log in to book an appointment
      </div>
    );
  }

  return (
    <DashboardLayout
      requiredRoles={[
        ROLES.ROLE_RECEPTIONIST,
        ROLES.ROLE_ADMIN,
        ROLES.ROLE_PATIENT,
      ]}
    >
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900">
            Book an Appointment
          </h1>
          <p className="text-gray-600 mt-2">
            Follow the steps below to schedule your appointment
          </p>
        </div>

        {/* Progress Steps */}
        <div className="card">
          <div className="flex items-center justify-between">
            <div
              className={`flex items-center gap-3 ${step >= 1 ? "text-primary-600" : "text-gray-400"}`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                  step >= 1 ? "bg-primary-600 text-white" : "bg-gray-200"
                }`}
              >
                1
              </div>
              <div>
                <p className="font-semibold">Select Date</p>
                <p className="text-sm">Choose appointment date</p>
              </div>
            </div>

            <div
              className={`flex-1 h-1 mx-4 ${step >= 2 ? "bg-primary-600" : "bg-gray-200"}`}
            ></div>

            <div
              className={`flex items-center gap-3 ${step >= 2 ? "text-primary-600" : "text-gray-400"}`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                  step >= 2 ? "bg-primary-600 text-white" : "bg-gray-200"
                }`}
              >
                2
              </div>
              <div>
                <p className="font-semibold">Select Time</p>
                <p className="text-sm">Pick available slot</p>
              </div>
            </div>

            <div
              className={`flex-1 h-1 mx-4 ${step >= 3 ? "bg-primary-600" : "bg-gray-200"}`}
            ></div>

            <div
              className={`flex items-center gap-3 ${step >= 3 ? "text-primary-600" : "text-gray-400"}`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                  step >= 3 ? "bg-primary-600 text-white" : "bg-gray-200"
                }`}
              >
                3
              </div>
              <div>
                <p className="font-semibold">Confirm Details</p>
                <p className="text-sm">Review & submit</p>
              </div>
            </div>
          </div>
        </div>

        {/* Step 1: Date Selection */}
        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div>
              <AppointmentCalendar
                selectedDate={selectedDate}
                onDateSelect={handleDateSelect}
              />
            </div>
            <div className="card">
              <h3 className="text-lg font-bold text-gray-900 mb-4">
                How to Book
              </h3>
              <div className="space-y-4">
                <div className="flex gap-3">
                  <span className="text-2xl">📅</span>
                  <div>
                    <p className="font-semibold text-gray-900">Select Date</p>
                    <p className="text-sm text-gray-600">
                      Choose a date from the calendar. Weekdays only.
                    </p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-2xl">⏰</span>
                  <div>
                    <p className="font-semibold text-gray-900">Select Time</p>
                    <p className="text-sm text-gray-600">
                      Pick an available time slot from our doctors.
                    </p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-2xl">📝</span>
                  <div>
                    <p className="font-semibold text-gray-900">
                      Provide Details
                    </p>
                    <p className="text-sm text-gray-600">
                      Share reason and select doctor for consultation.
                    </p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  if (!selectedDate) {
                    toast.error("Please select a date first");
                    return;
                  }
                  setStep(2);
                }}
                className="btn-primary w-full mt-6"
              >
                Next: Select Time →
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Time Selection */}
        {step === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div>
              <TimeSlotPicker
                selectedSlot={selectedTime}
                onSlotSelect={handleTimeSelect}
              />
            </div>
            <div className="card">
              <h3 className="text-lg font-bold text-gray-900 mb-4">
                Selected Date
              </h3>
              <div className="bg-primary-50 border border-primary-200 rounded-lg p-4 mb-6">
                <p className="text-sm text-gray-600">Appointment Date</p>
                <p className="text-2xl font-bold text-primary-600">
                  {selectedDate?.toLocaleDateString("en-US", {
                    weekday: "long",
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </p>
              </div>

              <div className="space-y-3">
                <button
                  onClick={() => setStep(3)}
                  disabled={!selectedTime}
                  className="btn-primary w-full disabled:opacity-50"
                >
                  Next: Confirm Details →
                </button>
                <button
                  onClick={() => setStep(1)}
                  className="btn-outline w-full"
                >
                  ← Back: Change Date
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Booking Form */}
        {step === 3 && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 card">
              <AppointmentForm
                onSubmit={handleFormSubmit}
                isLoading={isLoading}
                selectedDate={selectedDate}
                selectedTime={selectedTime}
              />
            </div>

            <div className="space-y-4">
              <div className="card">
                <h3 className="text-lg font-bold text-gray-900 mb-4">
                  Booking Summary
                </h3>
                <div className="space-y-3">
                  <div>
                    <p className="text-sm text-gray-600">Date</p>
                    <p className="font-semibold text-gray-900">
                      {selectedDate?.toLocaleDateString()}
                    </p>
                  </div>
                  <div className="border-t border-gray-200 pt-3">
                    <p className="text-sm text-gray-600">Time</p>
                    <p className="font-semibold text-gray-900">
                      {selectedTime || "Not selected"}
                    </p>
                  </div>
                </div>
              </div>

              <button onClick={() => setStep(2)} className="btn-outline w-full">
                ← Back: Change Time
              </button>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
