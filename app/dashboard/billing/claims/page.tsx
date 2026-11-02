"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import WorkspacePage from "../../components/WorkspacePage";
import { loadLocalProviders, type LocalProvider } from "../../../lib/local-provider-records";
import { loadPatients, type Patient } from "../../../lib/local-patient-records";

type ClaimStatus =
  | "Draft"
  | "Verification Required"
  | "Ready for Review"
  | "Submitted"
  | "Paid"
  | "Denied"
  | "Needs Correction";

type Claim = {
  id: string;
  claimNumber: string;
  patientName: string;
  patientId: string;
  providerId?: string;
  providerName: string;
  payerName: string;
  serviceDate: string;
  serviceDescription: string;
  diagnosisCode: string;
  procedureCode: string;
  amount: number;
  notes: string;
  status: ClaimStatus;
  verificationIssues: string[];
  payerReason?: string;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
};

type ClaimDraft = {
  patientName: string;
  patientId: string;
  providerId: string;
  providerName: string;
  payerName: string;
  serviceDate: string;
  serviceDescription: string;
  diagnosisCode: string;
  procedureCode: string;
  amount: string;
  notes: string;
};

const STORAGE_KEY = "medsync-billing-claims-v1";

const STATUSES: ClaimStatus[] = [
  "Draft",
  "Verification Required",
  "Ready for Review",
  "Submitted",
  "Paid",
  "Denied",
  "Needs Correction",
];

const EMPTY_DRAFT: ClaimDraft = {
  patientName: "",
  patientId: "",
  providerId: "",
  providerName: "",
  payerName: "",
  serviceDate: "",
  serviceDescription: "",
  diagnosisCode: "",
  procedureCode: "",
  amount: "",
  notes: "",
};

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const labelClass = "block text-sm font-medium text-slate-700";

function isClaimStatus(value: unknown): value is ClaimStatus {
  return (
    typeof value === "string" &&
    STATUSES.includes(value as ClaimStatus)
  );
}

function isClaim(value: unknown): value is Claim {
  if (typeof value !== "object" || value === null) return false;

  const claim = value as Record<string, unknown>;

  return (
    typeof claim.id === "string" &&
    typeof claim.claimNumber === "string" &&
    typeof claim.patientName === "string" &&
    typeof claim.patientId === "string" &&
    typeof claim.providerName === "string" &&
    typeof claim.payerName === "string" &&
    typeof claim.serviceDate === "string" &&
    typeof claim.serviceDescription === "string" &&
    typeof claim.diagnosisCode === "string" &&
    typeof claim.procedureCode === "string" &&
    typeof claim.amount === "number" &&
    Number.isFinite(claim.amount) &&
    typeof claim.notes === "string" &&
    isClaimStatus(claim.status) &&
    Array.isArray(claim.verificationIssues) &&
    claim.verificationIssues.every(
      (issue): issue is string => typeof issue === "string"
    ) &&
    typeof claim.createdAt === "string" &&
    typeof claim.updatedAt === "string" &&
    (claim.payerReason === undefined || typeof claim.payerReason === "string") &&
    (claim.submittedAt === undefined ||
      typeof claim.submittedAt === "string")
  );
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function formatDate(date: string) {
  if (!date) return "—";

  const parsed = new Date(`${date}T12:00:00`);

  if (Number.isNaN(parsed.getTime())) return date;

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

function statusClass(status: ClaimStatus) {
  switch (status) {
    case "Paid":
      return "bg-green-50 text-green-700";
    case "Ready for Review":
      return "bg-blue-50 text-blue-700";
    case "Submitted":
      return "bg-indigo-50 text-indigo-700";
    case "Verification Required":
    case "Needs Correction":
      return "bg-amber-50 text-amber-800";
    case "Denied":
      return "bg-red-50 text-red-700";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function csvCell(value: string | number) {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;

  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function ClaimsPage() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [providers, setProviders] = useState<LocalProvider[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClaimDraft>({ ...EMPTY_DRAFT });
  const [formError, setFormError] = useState("");

  const [activeClaimId, setActiveClaimId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [pendingPayerOutcome, setPendingPayerOutcome] = useState<
    "Denied" | "Needs Correction" | null
  >(null);
  const [payerReasonDraft, setPayerReasonDraft] = useState("");

  useEffect(() => {
    let cancelled = false;

    const timeoutId = window.setTimeout(() => {
      let savedClaims: Claim[] = [];

      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);

        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw);

          if (Array.isArray(parsed)) {
            savedClaims = parsed.filter(isClaim);
          }
        }
      } catch (error) {
        console.error("Could not load saved claims:", error);
      }

      if (!cancelled) {
        setClaims(savedClaims);
        setPatients(loadPatients());
        setProviders(loadLocalProviders());
        setHydrated(true);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(claims));
    } catch (error) {
      console.error("Could not save claims:", error);
    }
  }, [claims, hydrated]);

  const filteredClaims = useMemo(() => {
    const query = search.trim().toLowerCase();

    return claims
      .filter((claim) => {
        const searchable = [
          claim.claimNumber,
          claim.patientName,
          claim.patientId,
          claim.providerName,
          claim.payerName,
          claim.procedureCode,
          claim.diagnosisCode,
          claim.serviceDescription,
        ]
          .join(" ")
          .toLowerCase();

        return (
          searchable.includes(query) &&
          (statusFilter === "All" || claim.status === statusFilter)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() -
          new Date(a.updatedAt).getTime()
      );
  }, [claims, search, statusFilter]);

  const totalAmount = claims.reduce(
    (sum, claim) => sum + claim.amount,
    0
  );

  const reviewCount = claims.filter(
    (claim) =>
      claim.status === "Verification Required" ||
      claim.status === "Needs Correction"
  ).length;

  const submittedCount = claims.filter(
    (claim) => claim.status === "Submitted"
  ).length;

  const deniedCount = claims.filter(
    (claim) => claim.status === "Denied"
  ).length;

  const activeClaim = claims.find(
    (claim) => claim.id === activeClaimId
  );

  function openCreateForm() {
    const patient = patients[0];
    const provider = providers.find((item) => item.availability === "Available");

    setEditingId(null);
    setDraft({
      ...EMPTY_DRAFT,
      patientName: patient
        ? `${patient.firstName} ${patient.lastName}`.trim()
        : "",
      patientId: patient?.id ?? "",
      providerId: provider?.id ?? "",
      providerName: provider?.fullName ?? "",
      payerName: patient?.insuranceCompany ?? "",
    });
    setFormError("");
    setNotice("");
    setShowForm(true);
  }

  function openEditForm(claim: Claim) {
    if (claim.status === "Paid" || claim.status === "Submitted") {
      setNotice(
        "Submitted or paid claims cannot be edited here. Record a response or create a correction workflow first."
      );
      return;
    }

    setActiveClaimId(null);
    setEditingId(claim.id);
    setFormError("");
    setNotice("");
    setDraft({
      patientName: claim.patientName,
      patientId: claim.patientId,
      providerId: claim.providerId ?? providers.find(
        (provider) => provider.fullName === claim.providerName
      )?.id ?? "",
      providerName: claim.providerName,
      payerName: claim.payerName,
      serviceDate: claim.serviceDate,
      serviceDescription: claim.serviceDescription,
      diagnosisCode: claim.diagnosisCode,
      procedureCode: claim.procedureCode,
      amount: String(claim.amount),
      notes: claim.notes,
    });

    setShowForm(true);
  }

  function updateDraft<K extends keyof ClaimDraft>(
    key: K,
    value: ClaimDraft[K]
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFormError("");
  }

  function saveClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setNotice("");

    const selectedPatient = patients.find(
      (patient) => patient.id === draft.patientId
    );
    const selectedProvider = providers.find(
      (provider) => provider.id === draft.providerId
    );

    if (!selectedPatient || !selectedProvider) {
      setFormError("Select a patient and provider from the saved records.");
      return;
    }

    const normalized: ClaimDraft = {
      patientName: `${selectedPatient.firstName} ${selectedPatient.lastName}`.trim(),
      patientId: selectedPatient.id,
      providerId: selectedProvider.id,
      providerName: selectedProvider.fullName,
      payerName: selectedPatient.insuranceCompany.trim(),
      serviceDate: draft.serviceDate,
      serviceDescription: draft.serviceDescription.trim(),
      diagnosisCode: draft.diagnosisCode.trim().toUpperCase(),
      procedureCode: draft.procedureCode.trim().toUpperCase(),
      amount: draft.amount.trim(),
      notes: draft.notes.trim(),
    };

    if (
      !normalized.patientName ||
      !normalized.patientId ||
      !normalized.providerName ||
      !normalized.serviceDate ||
      !normalized.serviceDescription ||
      !normalized.diagnosisCode ||
      !normalized.procedureCode
    ) {
      setFormError("Complete all required fields before saving.");
      return;
    }

    if (!normalized.payerName) {
      setFormError("The selected patient has no insurance payer recorded. Add the policy to the patient profile before drafting an insurance claim.");
      return;
    }

    const amount = Number(normalized.amount);

    if (!normalized.amount || !Number.isFinite(amount) || amount <= 0) {
      setFormError("Enter a valid charge amount greater than zero.");
      return;
    }

    if (normalized.serviceDate > new Date().toISOString().slice(0, 10)) {
      setFormError("The service date cannot be in the future.");
      return;
    }

    if (
      (selectedPatient.policyStartDate &&
        normalized.serviceDate < selectedPatient.policyStartDate) ||
      (selectedPatient.policyEndDate &&
        normalized.serviceDate > selectedPatient.policyEndDate)
    ) {
      setFormError("The service date falls outside the coverage dates recorded on the patient profile. This is not a live eligibility result.");
      return;
    }

    const now = new Date().toISOString();

    if (editingId) {
      setClaims((current) =>
        current.map((claim) =>
          claim.id === editingId
            ? {
                ...claim,
                ...normalized,
                amount,
                status: "Draft",
                verificationIssues: [],
                updatedAt: now,
                submittedAt: undefined,
              }
            : claim
        )
      );

      setNotice(
        "Claim updated and returned to Draft. Run the checks again before review."
      );
    } else {
      const claimNumber = `MSC-${new Date().getFullYear()}-${crypto
        .randomUUID()
        .replace(/-/g, "")
        .slice(0, 8)
        .toUpperCase()}`;

      const newClaim: Claim = {
        id: crypto.randomUUID(),
        claimNumber,
        ...normalized,
        amount,
        status: "Draft",
        verificationIssues: [],
        createdAt: now,
        updatedAt: now,
      };

      setClaims((current) => [newClaim, ...current]);
      setNotice(
        `Claim ${claimNumber} created as a draft. It has not been submitted to an insurer.`
      );
    }

    setShowForm(false);
    setEditingId(null);
    setDraft({ ...EMPTY_DRAFT });
  }

  function deleteClaim(claim: Claim) {
    if (claim.status === "Submitted" || claim.status === "Paid") {
      setNotice(
        "Submitted or paid claims cannot be deleted from this interface."
      );
      return;
    }

    const confirmed = window.confirm(
      `Delete draft claim ${claim.claimNumber}? This removes the local record from this browser.`
    );

    if (!confirmed) return;

    setClaims((current) =>
      current.filter((item) => item.id !== claim.id)
    );

    if (activeClaimId === claim.id) setActiveClaimId(null);

    setNotice(`${claim.claimNumber} deleted from local browser storage.`);
  }

  function runClaimChecks(claim: Claim) {
    if (claim.status === "Submitted" || claim.status === "Paid") {
      setNotice(
        "This claim is already marked as submitted or paid. Review the payer response instead."
      );
      return;
    }

    const issues: string[] = [];

    if (!claim.patientName || !claim.patientId) {
      issues.push("Patient name or patient ID is missing.");
    }

    const patient = patients.find((item) => item.id === claim.patientId);
    if (!patient) {
      issues.push("The patient is not available in the local patient records.");
    } else {
      if (!patient.insuranceCompany) {
        issues.push("No insurance payer is recorded on the patient profile.");
      }

      if (patient.insuranceCompany && patient.insuranceCompany !== claim.payerName) {
        issues.push("The claim payer differs from the payer currently recorded on the patient profile.");
      }

      if (
        (patient.policyStartDate && claim.serviceDate < patient.policyStartDate) ||
        (patient.policyEndDate && claim.serviceDate > patient.policyEndDate)
      ) {
        issues.push("The service date falls outside the coverage dates recorded on the patient profile; insurer eligibility has not been checked.");
      }
    }

    if (!claim.providerName) {
      issues.push("Provider information is missing.");
    }

    if (!providers.some((provider) =>
      provider.id === claim.providerId ||
      (!claim.providerId && provider.fullName === claim.providerName)
    )) {
      issues.push("The provider is not available in the local provider records.");
    }

    if (!claim.payerName) {
      issues.push("Payer information is missing.");
    }

    if (!claim.serviceDate || Number.isNaN(Date.parse(claim.serviceDate))) {
      issues.push("A valid service date is required.");
    }

    if (!claim.diagnosisCode) {
      issues.push("A diagnosis code is missing.");
    }

    if (!claim.procedureCode) {
      issues.push("A procedure code is missing.");
    }

    if (!Number.isFinite(claim.amount) || claim.amount <= 0) {
      issues.push("The charge amount must be greater than zero.");
    }

    const duplicate = claims.some(
      (other) =>
        other.id !== claim.id &&
        other.patientId.trim().toLowerCase() ===
          claim.patientId.trim().toLowerCase() &&
        other.payerName.trim().toLowerCase() ===
          claim.payerName.trim().toLowerCase() &&
        other.serviceDate === claim.serviceDate &&
        other.procedureCode.trim().toLowerCase() ===
          claim.procedureCode.trim().toLowerCase()
    );

    if (duplicate) {
      issues.push(
        "A possible duplicate exists for the same patient, payer, service date, and procedure code."
      );
    }

    const now = new Date().toISOString();
    const nextStatus: ClaimStatus =
      issues.length > 0 ? "Verification Required" : "Ready for Review";

    setClaims((current) =>
      current.map((item) =>
        item.id === claim.id
          ? {
              ...item,
              status: nextStatus,
              verificationIssues: issues,
              updatedAt: now,
            }
          : item
      )
    );

    setNotice(
      issues.length > 0
        ? `${claim.claimNumber}: ${issues.length} issue(s) require review.`
        : `${claim.claimNumber}: basic checks passed. The claim is ready for human review.`
    );
  }

  function recordSubmission(claim: Claim) {
    if (claim.status !== "Ready for Review") {
      setNotice(
        "Run the basic checks and resolve the issues before recording a submission."
      );
      return;
    }

    const confirmed = window.confirm(
      "Only continue if this claim has actually been submitted through an authorized channel. This action records its status locally and does not transmit anything to an insurer."
    );

    if (!confirmed) return;

    const now = new Date().toISOString();

    setClaims((current) =>
      current.map((item) =>
        item.id === claim.id
          ? {
              ...item,
              status: "Submitted",
              submittedAt: now,
              updatedAt: now,
            }
          : item
      )
    );

    setNotice(
      `${claim.claimNumber} marked as Submitted locally. No payer transmission occurred.`
    );
  }

  function requestPayerOutcome(
    claim: Claim,
    outcome: "Paid" | "Denied" | "Needs Correction"
  ) {
    if (claim.status !== "Submitted") {
      setNotice("Record a submission before recording a payer outcome.");
      return;
    }

    if (outcome !== "Paid") {
      setPendingPayerOutcome(outcome);
      setPayerReasonDraft("");
      setNotice("");
      return;
    }

    const confirmed = window.confirm(
      `Record ${claim.claimNumber} as "${outcome}" based on a confirmed payer response or payment record?`
    );

    if (!confirmed) return;

    savePayerOutcome(claim, outcome, "");
  }

  function savePayerOutcome(
    claim: Claim,
    outcome: "Paid" | "Denied" | "Needs Correction",
    payerReason: string,
  ) {
    const now = new Date().toISOString();

    setClaims((current) =>
      current.map((item) =>
        item.id === claim.id
          ? { ...item, status: outcome, payerReason, updatedAt: now }
          : item
      )
    );

    setNotice(
      `${claim.claimNumber} status updated to ${outcome}. This is a local record, not an imported payer response.`
    );
    setPendingPayerOutcome(null);
    setPayerReasonDraft("");
  }

  function confirmPayerOutcome(claim: Claim) {
    if (!pendingPayerOutcome) return;

    const payerReason = payerReasonDraft.trim();
    if (!payerReason) {
      setNotice("Enter the payer-stated reason before recording this outcome.");
      return;
    }

    savePayerOutcome(claim, pendingPayerOutcome, payerReason);
  }

  function exportCsv() {
    if (filteredClaims.length === 0) {
      setNotice("There are no claims matching your current filters.");
      return;
    }

    const headers = [
      "Claim Number",
      "Patient",
      "Patient ID",
      "Provider",
      "Payer",
      "Service Date",
      "Diagnosis Code",
      "Procedure Code",
      "Amount USD",
      "Status",
      "Verification Issues",
      "Payer Response Reason",
      "Notes",
    ];

    const rows = filteredClaims.map((claim) => [
      claim.claimNumber,
      claim.patientName,
      claim.patientId,
      claim.providerName,
      claim.payerName,
      claim.serviceDate,
      claim.diagnosisCode,
      claim.procedureCode,
      claim.amount,
      claim.status,
      claim.verificationIssues.join("; "),
      claim.payerReason ?? "",
      claim.notes,
    ]);

    const csv = [
      headers.map(csvCell).join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\r\n");

    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `medsync-claims-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setNotice(`${filteredClaims.length} claim(s) exported to CSV.`);
  }

  return (
    <WorkspacePage
      title="Claims Management"
      description="Create, review, validate, and track medical claim records."
    >
      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-blue-950">
            Claim workspace
          </p>
          <p className="mt-1 text-sm leading-6 text-blue-900">
            Create and manage local claim records. Checks are preliminary
            rules, not an AI assessment or confirmation of insurance coverage.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          disabled={!hydrated}
          className="shrink-0 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          + Create claim
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Total claims", value: claims.length },
          { label: "Require review", value: reviewCount },
          { label: "Submitted status", value: submittedCount },
          { label: "Denied status", value: deniedCount },
        ].map((metric) => (
          <section
            key={metric.label}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <p className="text-sm text-slate-500">{metric.label}</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {hydrated ? metric.value : "—"}
            </p>
          </section>
        ))}
      </div>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Claim register
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Search claims, review individual records, and manage their
              local workflow status.
            </p>
          </div>

          <button
            type="button"
            onClick={exportCsv}
            disabled={!hydrated || filteredClaims.length === 0}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className={labelClass}>
            Search claims
            <input
              className={inputClass}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Claim number, patient, provider, payer..."
            />
          </label>

          <label className={labelClass}>
            Filter by status
            <select
              className={inputClass}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="All">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
        </div>

        {notice && (
          <div
            role="status"
            className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm leading-6 text-blue-900"
          >
            {notice}
          </div>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Claim / Patient</th>
                <th className="px-4 py-3 font-medium">Provider / Payer</th>
                <th className="px-4 py-3 font-medium">Service date</th>
                <th className="px-4 py-3 font-medium">Charge</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredClaims.map((claim) => (
                <tr key={claim.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-slate-900">
                      {claim.claimNumber}
                    </p>
                    <p className="mt-1 text-slate-700">
                      {claim.patientName}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      ID: {claim.patientId}
                    </p>
                  </td>

                  <td className="px-4 py-4">
                    <p className="text-slate-800">{claim.providerName}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Payer: {claim.payerName}
                    </p>
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                    {formatDate(claim.serviceDate)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-900">
                    {formatCurrency(claim.amount)}
                  </td>

                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(
                        claim.status
                      )}`}
                    >
                      {claim.status}
                    </span>

                    {claim.verificationIssues.length > 0 && (
                      <p className="mt-2 text-xs text-amber-800">
                        {claim.verificationIssues.length} issue(s) flagged
                      </p>
                    )}
                  </td>

                  <td className="px-4 py-4">
                    <div className="flex min-w-48 flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveClaimId(claim.id)}
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                      >
                        View
                      </button>

                      {claim.status !== "Submitted" &&
                        claim.status !== "Paid" && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(claim)}
                              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => runClaimChecks(claim)}
                              className="rounded-md border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                            >
                              Run checks
                            </button>
                          </>
                        )}
                    </div>
                  </td>
                </tr>
              ))}

              {hydrated && filteredClaims.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        className="size-6"
                        aria-hidden="true"
                      >
                        <path
                          d="M7 3.75h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.75a1 1 0 0 1 1-1Z"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M14 4v4h4M9 13h6M9 16h6"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>

                    <p className="mt-3 font-semibold text-slate-900">
                      {search || statusFilter !== "All"
                        ? "No matching claims"
                        : "No claim records yet"}
                    </p>

                    <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">
                      {search || statusFilter !== "All"
                        ? "Change your search or status filter to see other records."
                        : "Create your first claim to begin testing the claims workflow. No example claim records have been added."}
                    </p>

                    {!search && statusFilter === "All" && (
                      <button
                        type="button"
                        onClick={openCreateForm}
                        className="mt-4 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                      >
                        Create first claim
                      </button>
                    )}
                  </td>
                </tr>
              )}

              {!hydrated && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Loading saved claims...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            Showing {filteredClaims.length} of {claims.length} local claim
            record(s).
          </p>
          <p className="text-xs text-slate-500">
            Total recorded charges: {formatCurrency(totalAmount)}
          </p>
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="claim-form-title"
            className="my-4 w-full max-w-3xl rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 sm:p-6">
              <div>
                <h2
                  id="claim-form-title"
                  className="text-xl font-bold text-slate-900"
                >
                  {editingId ? "Edit claim" : "Create claim"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Enter the details needed for a preliminary claim record.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowForm(false)}
                aria-label="Close form"
                className="rounded-lg px-3 py-1.5 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            <form onSubmit={saveClaim} className="p-5 sm:p-6">
              {patients.length === 0 && (
                <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  No patient records are available. Add a patient before drafting a claim.
                </p>
              )}
              {providers.length === 0 && (
                <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  No provider records are available. Add a provider before drafting a claim.
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  Patient record *
                  <select
                    className={inputClass}
                    value={draft.patientId}
                    onChange={(event) => {
                      const patient = patients.find(
                        (item) => item.id === event.target.value
                      );
                      setDraft((current) => ({
                        ...current,
                        patientId: patient?.id ?? "",
                        patientName: patient
                          ? `${patient.firstName} ${patient.lastName}`.trim()
                          : "",
                        payerName: patient?.insuranceCompany ?? "",
                      }));
                      setFormError("");
                    }}
                    required
                  >
                    <option value="">Select patient</option>
                    {patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>
                        {patient.firstName} {patient.lastName} ({patient.id})
                      </option>
                    ))}
                  </select>
                </label>

                <label className={labelClass}>
                  Provider *
                  <select
                    className={inputClass}
                    value={draft.providerId}
                    onChange={(event) => {
                      const provider = providers.find(
                        (item) => item.id === event.target.value
                      );
                      setDraft((current) => ({
                        ...current,
                        providerId: provider?.id ?? "",
                        providerName: provider?.fullName ?? "",
                      }));
                      setFormError("");
                    }}
                    required
                  >
                    <option value="">Select provider</option>
                    {providers.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.fullName} · {provider.specialty}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={labelClass}>
                  Insurance payer from patient record
                  <input
                    className={inputClass}
                    value={draft.payerName}
                    readOnly
                  />
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    Copied from the local profile only; not verified with an insurer.
                  </span>
                </label>

                <label className={labelClass}>
                  Date of service *
                  <input
                    className={inputClass}
                    type="date"
                    value={draft.serviceDate}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) =>
                      updateDraft("serviceDate", e.target.value)
                    }
                    required
                  />
                </label>

                <label className={labelClass}>
                  Total charge (USD) *
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={draft.amount}
                    onChange={(e) => updateDraft("amount", e.target.value)}
                    placeholder="0.00"
                    required
                  />
                </label>

                <label className={labelClass}>
                  Diagnosis code *
                  <input
                    className={inputClass}
                    value={draft.diagnosisCode}
                    onChange={(e) =>
                      updateDraft("diagnosisCode", e.target.value)
                    }
                    maxLength={20}
                    placeholder="Enter the applicable code"
                    required
                  />
                </label>

                <label className={labelClass}>
                  Procedure code *
                  <input
                    className={inputClass}
                    value={draft.procedureCode}
                    onChange={(e) =>
                      updateDraft("procedureCode", e.target.value)
                    }
                    maxLength={20}
                    placeholder="Enter the applicable code"
                    required
                  />
                </label>

                <label className={`${labelClass} sm:col-span-2`}>
                  Service description *
                  <input
                    className={inputClass}
                    value={draft.serviceDescription}
                    onChange={(e) =>
                      updateDraft("serviceDescription", e.target.value)
                    }
                    maxLength={300}
                    placeholder="Description of the service provided"
                    required
                  />
                </label>

                <label className={`${labelClass} sm:col-span-2`}>
                  Internal notes
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={draft.notes}
                    onChange={(e) => updateDraft("notes", e.target.value)}
                    maxLength={2000}
                    placeholder="Optional notes for the billing team"
                  />
                </label>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  {formError}
                </p>
              )}

              <p className="mt-4 text-xs leading-5 text-slate-500">
                Saving creates a local Draft record. It does not verify
                insurance eligibility, confirm code validity, or submit
                a claim to a payer.
              </p>

              <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={patients.length === 0 || providers.length === 0}
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  {editingId ? "Save changes" : "Create draft"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {activeClaim && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="claim-detail-title"
            className="my-4 w-full max-w-2xl rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 sm:p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                  Claim details
                </p>
                <h2
                  id="claim-detail-title"
                  className="mt-2 text-xl font-bold text-slate-900"
                >
                  {activeClaim.claimNumber}
                </h2>
                <span
                  className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(
                    activeClaim.status
                  )}`}
                >
                  {activeClaim.status}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setActiveClaimId(null)}
                aria-label="Close claim details"
                className="rounded-lg px-3 py-1.5 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            <div className="space-y-5 p-5 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  ["Patient", activeClaim.patientName],
                  ["Patient ID", activeClaim.patientId],
                  ["Provider", activeClaim.providerName],
                  ["Insurance payer", activeClaim.payerName],
                  ["Service date", formatDate(activeClaim.serviceDate)],
                  ["Claim charge", formatCurrency(activeClaim.amount)],
                  ["Diagnosis code", activeClaim.diagnosisCode],
                  ["Procedure code", activeClaim.procedureCode],
                  ["Service", activeClaim.serviceDescription],
                  ["Payer response reason", activeClaim.payerReason || "Not recorded"],
                  ["Updated", formatDate(activeClaim.updatedAt.slice(0, 10))],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-lg border border-slate-200 p-3"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {label}
                    </p>
                    <p className="mt-1 wrap-break-word text-sm font-medium text-slate-900">
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              {activeClaim.notes && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Internal notes
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                    {activeClaim.notes}
                  </p>
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Preliminary check results
                </h3>

                {activeClaim.verificationIssues.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {activeClaim.verificationIssues.map((issue) => (
                      <li
                        key={issue}
                        className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"
                      >
                        {issue}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm leading-6 text-slate-500">
                    No issues have been recorded by the preliminary checks.
                    Run checks to review this claim. An empty list does not
                    confirm that the claim is valid.
                  </p>
                )}
              </div>

              {activeClaim.status === "Ready for Review" && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                  <p className="text-sm leading-6 text-blue-900">
                    Basic checks passed. A qualified person must review the
                    claim before it is submitted through an authorized channel.
                  </p>

                  <button
                    type="button"
                    onClick={() => recordSubmission(activeClaim)}
                    className="mt-3 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Record external submission
                  </button>
                  <p className="mt-2 text-xs leading-5 text-blue-800">
                    This records a status only. It does not transmit a claim.
                  </p>
                </div>
              )}

              {activeClaim.status === "Submitted" && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <h3 className="font-semibold text-slate-900">
                    Record confirmed payer outcome
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Only choose an outcome after checking the actual payer
                    response or payment record.
                  </p>

                  {!pendingPayerOutcome ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(
                        ["Paid", "Denied", "Needs Correction"] as const
                      ).map((outcome) => (
                        <button
                          type="button"
                          key={outcome}
                          onClick={() => requestPayerOutcome(activeClaim, outcome)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Record {outcome}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        confirmPayerOutcome(activeClaim);
                      }}
                      className="mt-4 space-y-3 rounded-lg border border-amber-200 bg-white p-4"
                    >
                      <label className="block text-sm font-medium text-slate-800">
                        Payer-stated reason for {pendingPayerOutcome} *
                        <textarea
                          required
                          maxLength={1000}
                          value={payerReasonDraft}
                          onChange={(event) => setPayerReasonDraft(event.target.value)}
                          className={`${inputClass} mt-2`}
                          rows={3}
                          placeholder="Enter the reason shown in the confirmed payer response"
                        />
                      </label>
                      <p className="text-xs leading-5 text-slate-500">
                        This text is recorded as supplied by the user. No payer response is imported or verified here.
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingPayerOutcome(null);
                            setPayerReasonDraft("");
                            setNotice("");
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                        >
                          Confirm {pendingPayerOutcome}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              <div className="flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => deleteClaim(activeClaim)}
                  disabled={
                    activeClaim.status === "Submitted" ||
                    activeClaim.status === "Paid"
                  }
                  className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Delete draft
                </button>

                <div className="flex flex-wrap gap-2">
                  {activeClaim.status !== "Submitted" &&
                    activeClaim.status !== "Paid" && (
                      <button
                        type="button"
                        onClick={() => runClaimChecks(activeClaim)}
                        className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        Run checks
                      </button>
                    )}

                  {activeClaim.status !== "Submitted" &&
                    activeClaim.status !== "Paid" && (
                      <button
                        type="button"
                        onClick={() => openEditForm(activeClaim)}
                        className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                      >
                        Edit claim
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => setActiveClaimId(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      <p className="mt-5 text-xs leading-5 text-slate-500">
        Frontend development mode: records are stored in this browser only.
        The checks are rule-based, not AI verification. This page is not
        connected to patient records, provider records, insurance eligibility
        services, clearinghouses, email, or a live billing database.
      </p>
    </WorkspacePage>
  );
}