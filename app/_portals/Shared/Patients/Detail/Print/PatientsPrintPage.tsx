// Shared by several portals › Patients › Detail › Print · route /dashboard/patients/[id]/print
// Page: Patient details on the hospital's letterhead, to print or save as PDF (the browser's "Save as PDF").
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import { getPatientFromApi, type ApiPatientRecord } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";

/**
 * Patient details on the hospital's letterhead, to print or save as PDF (the browser's "Save as PDF").
 * It shows only what the API sent for this user's role: fields they may not see never reach the page.
 */
export default function PrintPatientPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const org = user.organization;
  const [record, setRecord] = useState<ApiPatientRecord | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPatientFromApi(id)
      .then((result) => !cancelled && setRecord(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "This patient couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!record) return <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div>;

  const policy = record.policies[0];
  const printedBy = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
  const clinical = "medicalHistory" in record || "allergies" in record || "medications" in record;
  const emergency = "emergencyContactName" in record;
  const day = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }) : "");

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/patients/${record.id}`} className="text-sm font-semibold text-brand-blue">← Back to patient</Link>
        <Button icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      <article className="mx-auto max-w-[8.5in] bg-white p-10 text-[14px] leading-relaxed text-black shadow-sm ring-1 ring-black/10 print:p-0 print:shadow-none print:ring-0" data-patient-print>
        <header className="flex items-start justify-between gap-4 border-b-2 border-black/80 pb-3">
          <div>
            <p className="text-xl font-bold" dir="auto">{org.name}</p>
            <p className="text-sm text-black/70">{[org.hospitalEmail, org.whatsappNumber].filter(Boolean).join(" · ")}</p>
            {org.joinCode && <p className="text-sm text-black/70">Hospital code: {org.joinCode}</p>}
          </div>
          <div className="text-right">
            <p className="text-sm font-bold tracking-wide text-teal-700">MedSync</p>
            <p className="text-xs text-black/60">Patient details</p>
          </div>
        </header>

        <section className="mt-6">
          <h1 className="text-2xl font-bold" dir="auto">{record.firstName} {record.lastName}</h1>
          <p className="text-sm text-black/70">
            Patient ID <span className="font-mono">{record.memberCode ?? "—"}</span> · {record.status === "ACTIVE" ? "Active" : record.status === "INACTIVE" ? "Inactive" : "Archived"}
          </p>
        </section>

        <Section title="Personal details">
          <Row label="Date of birth" value={day(record.dateOfBirth) || (record.age !== null ? `Age ${record.age}` : "")} />
          <Row label="Sex" value={record.sex} />
          {record.fatherName && <Row label="Father's name" value={record.fatherName} />}
          <Row label="Registered" value={day(record.createdAt)} />
        </Section>

        <Section title="Contact">
          <Row label="Phone" value={record.phone} />
          <Row label="Email" value={record.email} />
          {"address" in record && <Row label="Address" value={[record.address, record.city, record.region, record.postalCode].filter(Boolean).join(", ")} />}
          {!("address" in record) && <Row label="City" value={[record.city, record.region].filter(Boolean).join(", ")} />}
        </Section>

        {policy && (
          <Section title="Insurance">
            <Row label="Insurance company" value={policy.payerName} />
            <Row label="Member ID" value={policy.memberId} />
            <Row label="Group number" value={policy.groupNumber} />
            <Row label="Policy holder" value={[policy.policyHolder, policy.relationship].filter(Boolean).join(" · ")} />
            <Row label="Coverage" value={[day(policy.effectiveFrom), day(policy.effectiveTo)].filter(Boolean).join(" – ")} />
            <Row label="Eligibility" value={policy.eligibilityStatus.replace(/_/g, " ").toLowerCase()} />
          </Section>
        )}

        {clinical && (
          <Section title="Medical information">
            <Row label="History" value={record.medicalHistory} />
            <Row label="Allergies" value={record.allergies} />
            <Row label="Medications" value={record.medications} />
          </Section>
        )}

        {emergency && (
          <Section title="Emergency contact">
            <Row label="Name" value={record.emergencyContactName} />
            <Row label="Relationship" value={record.emergencyContactRelationship} />
            <Row label="Phone" value={record.emergencyContactPhone} />
          </Section>
        )}

        <footer className="mt-10 border-t border-black/30 pt-2 text-xs text-black/60">
          Printed {new Date().toLocaleString()} by {printedBy}. Confidential: contains personal health information. Shows only the details this user is allowed to see.
        </footer>
      </article>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 break-inside-avoid">
      <h2 className="mb-2 border-b border-black/20 pb-1 text-sm font-bold uppercase tracking-wide">{title}</h2>
      <dl className="grid grid-cols-[11rem_1fr] gap-x-4 gap-y-1">{children}</dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <>
      <dt className="text-black/60">{label}</dt>
      <dd className="whitespace-pre-wrap" dir="auto">{value?.trim() || "Not recorded"}</dd>
    </>
  );
}
