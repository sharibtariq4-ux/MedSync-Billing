// Shared by several portals › Patients › Detail · route /dashboard/patients/[id]
// Page: One patient's record: contact, insurance, medical history, emergency contact and related cards.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { InviteToPortalButton, PatientAppointmentsCard } from "@/app/_portals/Shared/Patients/Detail/RecordExtras";
import SignInHelp from "@/app/_portals/Shared/Patients/Detail/SignInHelp";
import VisitHistoryCard from "@/app/_portals/Shared/Patients/Detail/VisitHistoryCard";
import FamilyCard from "@/app/_portals/Shared/Patients/Detail/FamilyCard";
import PatientTasksCard from "@/app/_portals/Shared/Patients/Detail/PatientTasksCard";
import VitalsTrendCard from "@/app/_portals/Shared/Patients/Detail/VitalsTrendCard";
import SendUpdateButton from "@/app/_portals/Shared/Patients/Detail/SendUpdateButton";
import { Printer } from "lucide-react";
import { getPatientFromApi, type ApiPatientRecord } from "@/app/lib/api-client";

/** The chart as this page displays it, flattened from the API record and its primary policy. */
type Patient = {
  id: string;
  firstName: string;
  lastName: string;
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
  textReminders: string;
  createdAt: string;
};

const DIRECTORY_URL = "/dashboard/patients";

function fromApiPatient(record: ApiPatientRecord): Patient {
  const policy = record.policies[0];
  return {
    id: record.id,
    createdAt: record.createdAt.slice(0, 10),
    firstName: record.firstName,
    lastName: record.lastName,
    dateOfBirth: record.dateOfBirth?.slice(0, 10) ?? "",
    sex: record.sex ?? "",
    phone: record.phone ?? "",
    email: record.email ?? "",
    address: record.address ?? "",
    city: record.city ?? "",
    state: record.region ?? "",
    zipCode: record.postalCode ?? "",
    status: record.status === "ACTIVE" ? "Active" : "Inactive",
    insuranceCompany: policy?.payerName ?? "",
    memberId: policy?.memberId ?? "",
    groupNumber: policy?.groupNumber ?? "",
    policyHolder: policy?.policyHolder ?? "",
    policyHolderRelationship: policy?.relationship ?? "",
    policyStartDate: policy?.effectiveFrom?.slice(0, 10) ?? "",
    policyEndDate: policy?.effectiveTo?.slice(0, 10) ?? "",
    medicalHistory: record.medicalHistory ?? "",
    allergies: record.allergies ?? "",
    medications: record.medications ?? "",
    emergencyContactName: record.emergencyContactName ?? "",
    emergencyContactRelationship: record.emergencyContactRelationship ?? "",
    emergencyContactPhone: record.emergencyContactPhone ?? "",
    referralSource: record.referralSource ?? "",
    referralDetail: record.referralDetail ?? "",
    textReminders: record.smsOptIn
      ? `Yes${record.smsConsentAt ? `, agreed ${record.smsConsentAt.slice(0, 10)}` : ""}`
      : record.smsOptedOutAt
        ? `No (opted out ${record.smsOptedOutAt.slice(0, 10)})`
        : "No consent recorded",
  };
}

export default function PatientDetailsPage() {
  return (
    <Suspense
      fallback={
        <div className="text-ink">
          <p className="text-sm text-ink-muted">Loading patient profile...</p>
        </div>
      }
    >
      <PatientDetailsContent />
    </Suspense>
  );
}

function PatientDetailsContent() {
  const params = useParams<{ id: string }>();
  const patientId = params.id;
  const { user, can } = useAuth();
  const seesBilling = can("claims.read") || can("invoices.read");
  const isPatient = user.role === "PATIENT";
  // The medical chart is for doctors and billers; updates come from doctors and the front desk.
  const seesChart = user.role === "DOCTOR" || user.role === "BILLING_SPECIALIST";
  const sendsUpdates = user.role === "ADMIN" || user.role === "RECEPTIONIST" || user.role === "DOCTOR";
  const backHref = isPatient ? "/dashboard/patient" : DIRECTORY_URL;
  const [patient, setPatient] = useState<Patient | null>(null);
  const [hasPortalAccount, setHasPortalAccount] = useState(false);
  const [mergedIntoId, setMergedIntoId] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;

    getPatientFromApi(patientId)
      .then((record) => {
        if (cancelled) return;
        setPatient(fromApiPatient(record));
        setHasPortalAccount(record.hasPortalAccount);
        setMergedIntoId(record.mergedIntoId ?? null);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Could not load this patient record.");
        }
      })
      .finally(() => {
        if (!cancelled) setHasLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [patientId]);

  if (!hasLoaded) {
    return (
      <div className="text-ink">
        <p className="text-sm text-ink-muted">Loading patient profile...</p>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="text-ink">
        <h1 className="text-xl font-semibold">{loadError ? "Patient record unavailable" : "Patient not found"}</h1>
        <p className="mt-2 text-sm text-ink-muted">
          {loadError || "This record may be unavailable to your account."}
        </p>
        <Link
          href={backHref}
          className="mt-4 inline-block text-brand-blue hover:underline"
        >
          ← {isPatient ? "Back to overview" : "Back to patients"}
        </Link>
      </div>
    );
  }

  return (
    <div className="text-ink">
      <div className="mx-auto max-w-5xl space-y-6">
        <Link href={backHref} className="inline-flex text-sm font-semibold text-brand-blue hover:text-teal">
          ← {isPatient ? "Back to overview" : "Back to patients"}
        </Link>

        {mergedIntoId && (
          <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-ink">
            This chart was merged into another one.{" "}
            <Link href={`/dashboard/patients/${mergedIntoId}`} className="font-semibold text-brand-blue hover:text-teal">Open the current chart</Link>
          </p>
        )}

        <section className="rounded-xl border border-line bg-surface p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm text-ink-muted">{patient.id}</p>
              <h1 className="mt-1 text-2xl font-semibold">
                {patient.firstName} {patient.lastName}
              </h1>
              <p className="mt-2 text-sm text-ink-muted">
                {patient.dateOfBirth || "DOB not recorded"}
                {" · "}
                {patient.sex || "Sex not specified"}
                {" · "}
                {patient.status}
              </p>
            </div>

            {!isPatient && (
              <div className="flex flex-wrap items-center gap-2">
                <InviteToPortalButton
                  patientId={patient.id}
                  email={patient.email}
                  name={`${patient.firstName} ${patient.lastName}`}
                  hasPortalAccount={hasPortalAccount}
                />
                <SignInHelp patientId={patient.id} hasPortalAccount={hasPortalAccount} />
                {can("clinical.read") && (
                  <Link href={`/dashboard/patients/${patient.id}/record`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Health record & labs
                  </Link>
                )}
                {can("clinical.read") && (
                  <Link href={`/dashboard/patients/${patient.id}/care`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Care plan
                  </Link>
                )}
                <Link href={`/dashboard/patients/${patient.id}/documents`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                  Documents
                </Link>
                {can("clinical.read") && (
                  <Link href={`/dashboard/patients/${patient.id}/photos`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Progress photos
                  </Link>
                )}
                {can("clinical.read") && (
                  <Link href={`/dashboard/patients/${patient.id}/letters`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Letters
                  </Link>
                )}
                <Link href={`/dashboard/patients/${patient.id}/forms`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                  Forms
                </Link>
                {!isPatient && (can("sales.write") || can("invoices.read") || can("appointments.write")) && (
                  <Link href={`/dashboard/patients/${patient.id}/wallet`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Packages & account
                  </Link>
                )}
                <Link href={`/dashboard/cases?patient=${patient.id}`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                  Cases
                </Link>
                <Link href={`/dashboard/patients/${patient.id}/disclosures`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                  Disclosures
                </Link>
                {seesBilling && (
                  <>
                    <Link href={`/dashboard/patients/${patient.id}/ledger`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                      Ledger
                    </Link>
                    <Link href="/dashboard/billing/prior-auths" className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                      Prior auths
                    </Link>
                  </>
                )}
                {seesChart && (
                  <Link href={`/dashboard/patients/${patient.id}/chart`} className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
                    Medical chart
                  </Link>
                )}
                {sendsUpdates && <SendUpdateButton patientId={patient.id} name={`${patient.firstName} ${patient.lastName}`.trim()} />}
                <Link
                  href={DIRECTORY_URL}
                  className="rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted"
                >
                  Edit in directory
                </Link>
              </div>
            )}
          </div>
        </section>

        <div className="grid gap-5 md:grid-cols-2">
          <InfoSection title="Contact information">
            <Info label="Phone" value={patient.phone} />
            <Info label="Email" value={patient.email} />
            <Info label="Street address" value={patient.address} />
            <Info label="City" value={patient.city} />
            <Info label="State" value={patient.state} />
            <Info label="ZIP code" value={patient.zipCode} />
            <Info label="Text reminders" value={patient.textReminders} />
            {!isPatient && (
              <Info
                label="Heard about us"
                value={[patient.referralSource, patient.referralDetail].filter(Boolean).join(" · ")}
              />
            )}
          </InfoSection>

          <InfoSection title="Insurance information">
            <Info label="Insurance company" value={patient.insuranceCompany} />
            <Info label="Member ID" value={patient.memberId} />
            <Info label="Group number" value={patient.groupNumber} />
            <Info label="Policy holder" value={patient.policyHolder} />
            <Info
              label="Relationship"
              value={patient.policyHolderRelationship}
            />
            <Info label="Policy start date" value={patient.policyStartDate} />
            <Info label="Policy end date" value={patient.policyEndDate} />

            <p className="text-xs text-amber-700 dark:text-amber-300">
              Insurance coverage has not been verified with an insurer.
            </p>
          </InfoSection>

          <InfoSection title="Medical history">
            <Info label="History" value={patient.medicalHistory} />
            <Info label="Allergies" value={patient.allergies} />
            <Info label="Current medications" value={patient.medications} />
          </InfoSection>

          <InfoSection title="Emergency contact">
            <Info label="Name" value={patient.emergencyContactName} />
            <Info
              label="Relationship"
              value={patient.emergencyContactRelationship}
            />
            <Info label="Phone" value={patient.emergencyContactPhone} />
          </InfoSection>
        </div>

        {!isPatient && can("clinical.read") && <VitalsTrendCard patientId={patient.id} />}

        <PatientAppointmentsCard patientId={patient.id} />

        {!isPatient && <FamilyCard patientId={patient.id} lastName={patient.lastName} canEdit={can("patients.write")} />}

        {!isPatient && <PatientTasksCard patientId={patient.id} patientName={`${patient.firstName} ${patient.lastName}`} />}

        <VisitHistoryCard patientId={patient.id} />

        <p className="text-xs text-ink-muted">
          Provided by your organization&apos;s secure API. Fields your role is not
          permitted to view are not sent to this browser.
        </p>

        {!isPatient && (
          <div className="flex justify-end">
            <Link
              href={`/dashboard/patients/${patient.id}/print`}
              target="_blank"
              className="inline-flex items-center gap-2 rounded-md bg-brand-blue px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
              data-print-patient
            >
              <Printer className="size-4" aria-hidden="true" /> Print Patient Details
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <h2 className="font-semibold">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Info({
  label,
  value,
}: {
  label: string;
  value?: string;
}) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
        {label}
      </p>
      <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm">
        {value?.trim() || "Not recorded"}
      </p>
    </div>
  );
}
