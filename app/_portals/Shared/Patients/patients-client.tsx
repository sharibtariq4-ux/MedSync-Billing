// Shared by several portals › Patients
// Part of this tab: The "Patients" page. Patient demographics, insurance, and authorized medical information.

"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import PatientExportButtons from "@/app/_portals/Shared/components/PatientExportButtons";
import {
  createPatientInApi,
  listPatientsFromApi,
  updatePatientInApi,
  type ApiPatientRecord,
  type PatientPayload,
} from "@/app/lib/api-client";
import { getReferralSources } from "@/app/lib/business-client";
import Alert from "@/app/components/ui/Alert";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import { useAuth } from "@/app/lib/auth/AuthProvider";

type Patient = {
  id: string;
  createdAt: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  fatherName: string;
  age: string;
  /** A new ID card number. A saved one is never sent back to the page. */
  nationalId: string;
  dateOfBirth: string;
  sex: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  status: "Active" | "Inactive";
  insuranceCompany: string;
  memberId: string;
  groupNumber: string;
  policyHolder: string;
  policyHolderRelationship: string;
  policyStartDate: string;
  policyEndDate: string;
  medicalHistory: string;
  allergies: string;
  medications: string;
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactPhone: string;
  referralSource: string;
  referralDetail: string;
  smsOptIn: boolean;
};

function fromApiPatient(patient: ApiPatientRecord): Patient {
  const policy = patient.policies[0];
  return {
    id: patient.id,
    createdAt: patient.createdAt.slice(0, 10),
    memberCode: patient.memberCode ?? "",
    firstName: patient.firstName,
    lastName: patient.lastName,
    fatherName: patient.fatherName ?? "",
    age: patient.age?.toString() ?? "",
    nationalId: "",
    dateOfBirth: patient.dateOfBirth?.slice(0, 10) ?? "",
    sex: patient.sex ?? "",
    phone: patient.phone ?? "",
    email: patient.email ?? "",
    address: patient.address ?? "",
    city: patient.city ?? "",
    state: patient.region ?? "",
    zipCode: patient.postalCode ?? "",
    status: patient.status === "ACTIVE" ? "Active" : "Inactive",
    insuranceCompany: policy?.payerName ?? "",
    memberId: policy?.memberId ?? "",
    groupNumber: policy?.groupNumber ?? "",
    policyHolder: policy?.policyHolder ?? "",
    policyHolderRelationship: policy?.relationship ?? "",
    policyStartDate: policy?.effectiveFrom?.slice(0, 10) ?? "",
    policyEndDate: policy?.effectiveTo?.slice(0, 10) ?? "",
    medicalHistory: patient.medicalHistory ?? "",
    allergies: patient.allergies ?? "",
    medications: patient.medications ?? "",
    emergencyContactName: patient.emergencyContactName ?? "",
    emergencyContactRelationship: patient.emergencyContactRelationship ?? "",
    emergencyContactPhone: patient.emergencyContactPhone ?? "",
    referralSource: patient.referralSource ?? "",
    referralDetail: patient.referralDetail ?? "",
    smsOptIn: patient.smsOptIn ?? false,
  };
}

function toApiPatient(patient: Omit<Patient, "id" | "createdAt">): PatientPayload {
  const optional = (value: string) => value.trim() || undefined;
  return {
    firstName: patient.firstName.trim(),
    lastName: patient.lastName.trim(),
    fatherName: patient.fatherName.trim(),
    age: patient.age.trim() ? Number(patient.age) : undefined,
    nationalId: optional(patient.nationalId),
    dateOfBirth: optional(patient.dateOfBirth),
    sex: optional(patient.sex),
    status: patient.status === "Active" ? "ACTIVE" : "INACTIVE",
    phone: optional(patient.phone),
    email: optional(patient.email)?.toLowerCase(),
    address: optional(patient.address),
    city: optional(patient.city),
    region: optional(patient.state),
    postalCode: optional(patient.zipCode),
    insuranceCompany: optional(patient.insuranceCompany),
    memberId: optional(patient.memberId),
    groupNumber: optional(patient.groupNumber),
    policyHolder: optional(patient.policyHolder),
    policyHolderRelationship: optional(patient.policyHolderRelationship),
    policyStartDate: optional(patient.policyStartDate),
    policyEndDate: optional(patient.policyEndDate),
    emergencyContactName: optional(patient.emergencyContactName),
    emergencyContactRelationship: optional(patient.emergencyContactRelationship),
    emergencyContactPhone: optional(patient.emergencyContactPhone),
    referralSource: patient.referralSource.trim(),
    referralDetail: patient.referralDetail.trim(),
    smsOptIn: patient.smsOptIn,
    medicalHistory: optional(patient.medicalHistory),
    allergies: optional(patient.allergies),
    medications: optional(patient.medications),
  };
}

const emptyPatient: Omit<Patient, "id" | "createdAt"> = {
  memberCode: "",
  firstName: "",
  lastName: "",
  fatherName: "",
  age: "",
  nationalId: "",
  dateOfBirth: "",
  sex: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  zipCode: "",
  status: "Active",
  insuranceCompany: "",
  memberId: "",
  groupNumber: "",
  policyHolder: "",
  policyHolderRelationship: "",
  policyStartDate: "",
  policyEndDate: "",
  medicalHistory: "",
  allergies: "",
  medications: "",
  emergencyContactName: "",
  emergencyContactRelationship: "",
  emergencyContactPhone: "",
  referralSource: "",
  referralDetail: "",
  smsOptIn: false,
};

/**
 * Where the patient is from. Patients in Pakistan pay themselves, so their form has no insurance
 * section; patients in the USA and other countries usually have an insurance plan.
 */
type Origin = "PK" | "OTHER";
const ORIGINS: Array<{ key: Origin; title: string; text: string }> = [
  { key: "PK", title: "Pakistan", text: "No insurance. Province and postal code." },
  { key: "OTHER", title: "Other country (USA etc.)", text: "With an insurance plan. State and ZIP code." },
];
const hasInsurance = (patient: Pick<Patient, "insuranceCompany" | "memberId" | "groupNumber" | "policyHolder">) =>
  Boolean(patient.insuranceCompany || patient.memberId || patient.groupNumber || patient.policyHolder);
const NO_INSURANCE = {
  insuranceCompany: "", memberId: "", groupNumber: "", policyHolder: "", policyHolderRelationship: "", policyStartDate: "", policyEndDate: "",
};

const fieldClass =
  "w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20";

const labelClass = "mb-1 block text-sm font-medium text-ink";

export default function PatientsPage() {
  const { can, user } = useAuth();
  const canManagePatients = can("patients.write");
  // A hospital that bills in rupees is in Pakistan, so its new patients start with the Pakistan form.
  const homeOrigin: Origin = user.organization.currency === "PKR" ? "PK" : "OTHER";
  const [origin, setOrigin] = useState<Origin>(homeOrigin);
  // Clinical fields are only offered to roles the API lets write them.
  const canEditClinical = can("clinical.write");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [dataSource, setDataSource] = useState<"loading" | "api" | "error">("loading");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  // "Add New Patient" buttons on other pages link here with ?add=1. This page loads only in the browser.
  const [showForm, setShowForm] = useState(() => canManagePatients && new URLSearchParams(window.location.search).has("add"));
  const [added, setAdded] = useState<{ id: string; name: string; memberCode: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyPatient);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [referralSources, setReferralSources] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    getReferralSources()
      .then((result) => !cancelled && setReferralSources(result.sources))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    listPatientsFromApi()
      .then((records) => {
        if (cancelled) return;
        // Keep anyone who was added while this list was still loading.
        setPatients((current) => {
          const listed = new Set(records.map((record) => record.id));
          return [...current.filter((patient) => !listed.has(patient.id)), ...records.map(fromApiPatient)];
        });
        setDataSource("api");
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Could not load patients.");
        setDataSource("error");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredPatients = useMemo(() => {
    const term = search.trim().toLowerCase();

    return patients.filter((patient) => {
      const matchesSearch = [
        patient.memberCode,
        patient.fatherName,
        patient.firstName,
        patient.lastName,
        patient.email,
        patient.phone,
        patient.insuranceCompany,
        patient.memberId,
      ].some((value) => value.toLowerCase().includes(term));

      const matchesStatus =
        statusFilter === "All" || patient.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [patients, search, statusFilter]);

  function openCreateForm() {
    setEditingId(null);
    setForm({ ...emptyPatient });
    setOrigin(homeOrigin);
    setError("");
    setShowForm(true);
  }

  function openEditForm(patient: Patient) {
    setEditingId(patient.id);

    const patientFields = {
  memberCode: patient.memberCode,
  firstName: patient.firstName,
  lastName: patient.lastName,
  fatherName: patient.fatherName,
  age: patient.age,
  nationalId: "",
  dateOfBirth: patient.dateOfBirth,
  sex: patient.sex,
  phone: patient.phone,
  email: patient.email,
  address: patient.address,
  city: patient.city,
  state: patient.state,
  zipCode: patient.zipCode,
  status: patient.status,
  insuranceCompany: patient.insuranceCompany,
  memberId: patient.memberId,
  groupNumber: patient.groupNumber,
  policyHolder: patient.policyHolder,
  policyHolderRelationship: patient.policyHolderRelationship,
  policyStartDate: patient.policyStartDate,
  policyEndDate: patient.policyEndDate,
  medicalHistory: patient.medicalHistory,
  allergies: patient.allergies,
  medications: patient.medications,
  emergencyContactName: patient.emergencyContactName,
  emergencyContactRelationship: patient.emergencyContactRelationship,
  emergencyContactPhone: patient.emergencyContactPhone,
  referralSource: patient.referralSource,
  referralDetail: patient.referralDetail,
  smsOptIn: patient.smsOptIn,
};

    setForm(patientFields);
    // Someone with an insurance plan on file is shown the form with insurance.
    setOrigin(hasInsurance(patient) ? "OTHER" : homeOrigin);
    setError("");
    setShowForm(true);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const cleanedForm = {
      ...form,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      email: form.email.trim().toLowerCase(),
    };

    if (!cleanedForm.firstName || !cleanedForm.lastName) {
      setError("First name and last name are required.");
      return;
    }

    if (cleanedForm.dateOfBirth && cleanedForm.dateOfBirth > new Date().toISOString().slice(0, 10)) {
      setError("Date of birth cannot be in the future.");
      return;
    }

    if (cleanedForm.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedForm.email)) {
      setError("Enter a valid email address.");
      return;
    }

    if (cleanedForm.age && (!/^\d{1,3}$/.test(cleanedForm.age) || Number(cleanedForm.age) > 130)) {
      setError("Enter the age in years.");
      return;
    }
    if (cleanedForm.nationalId.trim() && cleanedForm.nationalId.trim().length < 5) {
      setError("Enter the full ID card number.");
      return;
    }
    // Numbers saved earlier without a country code can stay as they are.
    for (const [label, value] of [["Phone", cleanedForm.phone], ["Emergency contact phone", cleanedForm.emergencyContactPhone]]) {
      const problem = value.startsWith("+") ? phoneError(value) : undefined;
      if (problem) {
        setError(`${label}: ${problem}`);
        return;
      }
    }

    if (origin === "OTHER" && cleanedForm.policyStartDate && cleanedForm.policyEndDate &&
      cleanedForm.policyEndDate < cleanedForm.policyStartDate) {
      setError("Insurance end date cannot be before its start date.");
      return;
    }

    setIsSaving(true);
    try {
      // Always saves, even if the patient list is still loading or couldn't load.
      // The Pakistan form sends no insurance. A plan saved earlier is left as it is.
      const payload = toApiPatient(origin === "PK" ? { ...cleanedForm, ...NO_INSURANCE } : cleanedForm);
      const saved = editingId
        ? await updatePatientInApi(editingId, payload)
        : await createPatientInApi(payload);
      const mapped = fromApiPatient(saved);
      setPatients((current) => editingId
        ? current.map((patient) => patient.id === editingId ? mapped : patient)
        : [mapped, ...current.filter((patient) => patient.id !== mapped.id)]
      );
      if (!editingId) setAdded({ id: mapped.id, name: `${mapped.firstName} ${mapped.lastName}`, memberCode: mapped.memberCode });

      setShowForm(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this patient.");
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleStatus(patient: Patient) {
    const nextStatus = patient.status === "Active" ? "Inactive" : "Active";

    if (
      nextStatus === "Inactive" &&
      !window.confirm(
        `Mark ${patient.firstName} ${patient.lastName} as inactive?`
      )
    ) {
      return;
    }

    try {
      const saved = await updatePatientInApi(patient.id, {
        status: nextStatus === "Active" ? "ACTIVE" : "INACTIVE",
      });
      const mapped = fromApiPatient(saved);
      setPatients((current) => current.map((item) => item.id === patient.id ? mapped : item));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update patient status.");
    }
  }

  const activeCount = patients.filter((p) => p.status === "Active").length;

  return (
    <div className="text-ink">
      <div className="space-y-6">
        <PageHeader
          title="Patients"
          description="Patient demographics, insurance, and authorized medical information."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {user.role !== "PATIENT" && <PatientExportButtons />}
              {canManagePatients && (
              <button
                onClick={openCreateForm}
                disabled={dataSource === "loading" || dataSource === "error" || isSaving}
                className="rounded-md bg-brand-blue px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-50"
              >
                + Add patient
              </button>
              )}
            </div>
          }
        />

        {dataSource === "loading" && (
          <p role="status" className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-muted">
            Loading patients...
          </p>
        )}
        {dataSource === "error" && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-ink">
            <p>{error || "Patient records could not be loaded."}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border border-red-500/40 bg-surface px-3 py-2 font-semibold text-red-700 hover:bg-red-500/10 dark:text-red-300"
            >
              Retry
            </button>
          </div>
        )}
        {dataSource === "api" && !canManagePatients && (
          <p className="rounded-lg border border-brand-blue/20 bg-brand-blue/10 p-4 text-sm text-ink">
            Read-only patient access. Patient data returned by the server is limited to your role.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryCard label="Total patients" value={patients.length} />
          <SummaryCard label="Active patients" value={activeCount} />
          <SummaryCard label="Inactive patients" value={patients.length - activeCount} />
        </div>

        <section className="rounded-xl border border-line bg-surface">
          <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, ID, email, phone, or insurance..."
              className={`${fieldClass} flex-1`}
              aria-label="Search patients"
            />

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className={`${fieldClass} sm:w-48 sm:flex-none`}
              aria-label="Filter by status"
            >
              <option value="All">All statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          {added && (
            <div className="p-4">
              <Alert tone="success" title={`${added.name}: ${added.memberCode}`} action={
                <Link href={`/dashboard/patient-qr?patient=${added.id}`} className="font-semibold text-brand-blue hover:underline">Generate QR code →</Link>
              }>
                The patient was added. They need this ID to sign up.
              </Alert>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-212.5 text-left text-sm">
              <thead className="bg-surface-muted text-xs uppercase text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Insurance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredPatients.map((patient) => (
                  <tr key={patient.id} className="hover:bg-surface-muted">
                    <td className="px-4 py-4">
                      <Link
                        href={`/dashboard/patients/${patient.id}`}
                        className="font-medium text-brand-blue hover:underline"
                      >
                        {patient.firstName} {patient.lastName}
                      </Link>
                      <div className="mt-1 font-mono text-xs text-ink-muted">{patient.memberCode}</div>
                    </td>
                    <td className="px-4 py-4">
                      <div>{patient.email || "No email"}</div>
                      <div className="mt-1 text-xs text-ink-muted">
                        {patient.phone || "No phone"}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {patient.insuranceCompany || "Not recorded"}
                      <div className="mt-1 text-xs text-ink-muted">
                        {patient.memberId || "No member ID"}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        patient.status === "Active"
                          ? "bg-green-100 text-green-800"
                          : "bg-surface-muted text-ink-muted"
                      }`}>
                        {patient.status}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-3">
                        <Link
                          href={`/dashboard/patients/${patient.id}`}
                          className="text-brand-blue hover:underline"
                        >
                          View
                        </Link>
                        {canManagePatients && (
                          <>
                            <button
                              onClick={() => openEditForm(patient)}
                              className="text-brand-blue hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => void toggleStatus(patient)}
                              className="text-ink-muted hover:underline"
                            >
                              {patient.status === "Active" ? "Archive" : "Reactivate"}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredPatients.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-ink-muted">
                      No patients match your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-line px-4 py-3 text-xs text-ink-muted">
            Showing {filteredPatients.length} of {patients.length} patients.
            {dataSource === "api" && " Records are provided by your organization's secure API."}
          </div>
        </section>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-3 sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="patient-form-title"
            className="mx-auto my-4 max-w-4xl rounded-xl bg-surface shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-line p-5">
              <div>
                <h2 id="patient-form-title" className="text-lg font-semibold">
                  {editingId ? "Edit patient" : "Register patient"}
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Fields marked * are required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md px-3 py-2 text-ink-muted hover:bg-surface-muted"
                aria-label="Close form"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6 p-5">
              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-ink">Patient is from</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {ORIGINS.map((option) => (
                    <label key={option.key}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 has-focus-visible:ring-2 has-focus-visible:ring-brand-blue ${origin === option.key ? "border-brand-blue bg-brand-blue/10" : "border-line hover:border-brand-blue/50"}`}>
                      <input type="radio" name="patient-origin" className="mt-1 accent-brand-blue" checked={origin === option.key} onChange={() => setOrigin(option.key)} />
                      <span>
                        <span className="block text-sm font-semibold text-ink">{option.title}</span>
                        <span className="block text-xs text-ink-muted">{option.text}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {origin === "PK" && editingId && hasInsurance(form) && (
                  <p className="mt-2 text-xs text-ink-muted">This patient has an insurance plan on file. It is kept, but not shown on the Pakistan form.</p>
                )}
              </fieldset>

              <FormSection title="Demographics and contact">
                <Field label="First name *">
                  <input required maxLength={80} className={fieldClass} value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                </Field>
                <Field label="Last name *">
                  <input required maxLength={80} className={fieldClass} value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                </Field>
                <Field label="Father's name">
                  <input maxLength={120} className={fieldClass} value={form.fatherName}
                    onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
                </Field>
                <Field label="Age">
                  <input inputMode="numeric" maxLength={3} className={fieldClass} value={form.age}
                    onChange={(e) => setForm({ ...form, age: e.target.value })} />
                </Field>
                <Field label={editingId ? "New CNIC / ID card number (leave blank to keep the saved one)" : "CNIC / ID card number"}>
                  <input maxLength={30} autoComplete="off" className={fieldClass} value={form.nationalId}
                    onChange={(e) => setForm({ ...form, nationalId: e.target.value })} />
                </Field>
                <Field label="Date of birth">
                  <input type="date" max={new Date().toISOString().slice(0, 10)} className={fieldClass}
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
                </Field>
                <Field label="Sex">
                  <select className={fieldClass} value={form.sex}
                    onChange={(e) => setForm({ ...form, sex: e.target.value })}>
                    <option value="">Not specified</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                    <option value="Intersex">Intersex</option>
                    <option value="Prefer not to say">Prefer not to say</option>
                  </select>
                </Field>
                <PhoneField key={`phone-${editingId ?? "new"}`} label="Phone" value={form.phone} autoComplete="off"
                  onChange={(phone) => setForm((current) => ({ ...current, phone }))} />
                <Field label="Email">
                  <input type="email" maxLength={254} className={fieldClass} value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </Field>
                <Field label="Street address">
                  <input maxLength={160} className={fieldClass} value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </Field>
                <Field label="City">
                  <input maxLength={100} className={fieldClass} value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </Field>
                <Field label={origin === "PK" ? "Province" : "State"}>
                  <input maxLength={50} className={fieldClass} value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })} />
                </Field>
                <Field label={origin === "PK" ? "Postal code" : "ZIP code"}>
                  <input maxLength={15} className={fieldClass} value={form.zipCode}
                    onChange={(e) => setForm({ ...form, zipCode: e.target.value })} />
                </Field>
              </FormSection>

              {origin === "OTHER" && (
              <FormSection title="Insurance information">
                <Field label="Insurance company">
                  <input maxLength={120} className={fieldClass} value={form.insuranceCompany}
                    onChange={(e) => setForm({ ...form, insuranceCompany: e.target.value })} />
                </Field>
                <Field label="Member ID">
                  <input maxLength={100} className={fieldClass} value={form.memberId}
                    onChange={(e) => setForm({ ...form, memberId: e.target.value })} />
                </Field>
                <Field label="Group number">
                  <input maxLength={100} className={fieldClass} value={form.groupNumber}
                    onChange={(e) => setForm({ ...form, groupNumber: e.target.value })} />
                </Field>
                <Field label="Policy holder">
                  <input maxLength={160} className={fieldClass} value={form.policyHolder}
                    onChange={(e) => setForm({ ...form, policyHolder: e.target.value })} />
                </Field>
                <Field label="Relationship to holder">
                  <select className={fieldClass} value={form.policyHolderRelationship}
                    onChange={(e) => setForm({ ...form, policyHolderRelationship: e.target.value })}>
                    <option value="">Select relationship</option>
                    <option>Self</option>
                    <option>Spouse</option>
                    <option>Parent</option>
                    <option>Child</option>
                    <option>Other</option>
                  </select>
                </Field>
                <Field label="Policy start date">
                  <input type="date" className={fieldClass} value={form.policyStartDate}
                    onChange={(e) => setForm({ ...form, policyStartDate: e.target.value })} />
                </Field>
                <Field label="Policy end date">
                  <input type="date" className={fieldClass} value={form.policyEndDate}
                    onChange={(e) => setForm({ ...form, policyEndDate: e.target.value })} />
                </Field>
              </FormSection>
              )}

              {canEditClinical && (
              <FormSection title="Medical information">
                <Field label="Medical history">
                  <textarea rows={3} maxLength={3000} className={fieldClass} value={form.medicalHistory}
                    onChange={(e) => setForm({ ...form, medicalHistory: e.target.value })} />
                </Field>
                <Field label="Allergies">
                  <textarea rows={3} maxLength={2000} className={fieldClass} value={form.allergies}
                    onChange={(e) => setForm({ ...form, allergies: e.target.value })} />
                </Field>
                <Field label="Current medications">
                  <textarea rows={3} maxLength={2000} className={fieldClass} value={form.medications}
                    onChange={(e) => setForm({ ...form, medications: e.target.value })} />
                </Field>
              </FormSection>
              )}

              <FormSection title="Emergency contact">
                <Field label="Contact name">
                  <input maxLength={160} className={fieldClass} value={form.emergencyContactName}
                    onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} />
                </Field>
                <Field label="Relationship">
                  <input maxLength={80} className={fieldClass} value={form.emergencyContactRelationship}
                    onChange={(e) => setForm({ ...form, emergencyContactRelationship: e.target.value })} />
                </Field>
                <PhoneField key={`emergency-${editingId ?? "new"}`} label="Contact phone" value={form.emergencyContactPhone} autoComplete="off"
                  onChange={(emergencyContactPhone) => setForm((current) => ({ ...current, emergencyContactPhone }))} />
              </FormSection>

              <FormSection title="Text messages">
                <label className="flex items-start gap-3 text-sm text-ink sm:col-span-2">
                  <input type="checkbox" className="mt-1 size-4" checked={form.smsOptIn}
                    onChange={(e) => setForm({ ...form, smsOptIn: e.target.checked })} />
                  <span>
                    The patient agreed to appointment reminders by text at the phone number above.
                    <span className="block text-xs text-ink-muted">Only tick this when the patient said yes (verbally or on an intake form). They can reply STOP at any time. Message and data rates may apply.</span>
                  </span>
                </label>
              </FormSection>

              <FormSection title="How they heard about us">
                <Field label="Referral source">
                  <select className={fieldClass} value={form.referralSource}
                    onChange={(e) => setForm({ ...form, referralSource: e.target.value })}>
                    <option value="">Not recorded</option>
                    {[...referralSources, ...(form.referralSource && !referralSources.includes(form.referralSource) ? [form.referralSource] : [])].map((source) => (
                      <option key={source} value={source}>{source}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Referred by (optional)">
                  <input maxLength={160} className={fieldClass} value={form.referralDetail} placeholder="Dr. Lee, a friend's name, a campaign…"
                    onChange={(e) => setForm({ ...form, referralDetail: e.target.value })} />
                </Field>
              </FormSection>

              {error && (
                <p role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-4">
                <button type="button" onClick={() => setShowForm(false)}
                  className="rounded-md border border-line px-4 py-2 text-sm hover:bg-surface-muted">
                  Cancel
                </button>
                <button type="submit" disabled={isSaving}
                  className="rounded-md bg-brand-blue px-4 py-2 text-sm font-medium text-white hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-50">
                  {isSaving ? "Saving..." : editingId ? "Save changes" : "Create patient"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-ink">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}
