// Patient portal › Health Record · route /dashboard/patient/health-record
// Page: The patient's own health record: what's on file, shared results, contact details and a download.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download, Pencil } from "lucide-react";
import HealthItems from "@/app/components/clinical/HealthItems";
import LabOrders from "@/app/components/clinical/LabOrders";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import TextField from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { downloadHealthRecord, getMyHealthRecord, updateMyDetails, type MyDetails, type MyHealthRecord } from "@/app/lib/health-client";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type TextKey = Exclude<keyof MyDetails, "smsOptIn">;
const DETAILS: Array<{ key: TextKey; label: string; max: number }> = [
  { key: "phone", label: "Phone", max: 30 },
  { key: "address", label: "Street address", max: 200 },
  { key: "city", label: "City", max: 80 },
  { key: "region", label: "State", max: 40 },
  { key: "postalCode", label: "ZIP code", max: 15 },
  { key: "emergencyContactName", label: "Emergency contact", max: 120 },
  { key: "emergencyContactRelationship", label: "Relationship to you", max: 60 },
  { key: "emergencyContactPhone", label: "Emergency contact's phone", max: 30 },
];

/** The patient's own health record: what's on file, shared results, contact details and a download. */
export default function MyHealthRecordPage() {
  const { user } = useAuth();
  const [record, setRecord] = useState<MyHealthRecord | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!user.patientId) return;
    let cancelled = false;
    getMyHealthRecord()
      .then((result) => !cancelled && setRecord(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your health record could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [user.patientId]);

  async function download() {
    setDownloading(true);
    setError("");
    try {
      await downloadHealthRecord();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Your record couldn't be downloaded.");
    } finally {
      setDownloading(false);
    }
  }

  if (!user.patientId) {
    return (
      <>
        <PageHeader eyebrow="My care" title="My health record" />
        <Alert tone="info" title="Your account isn't linked to your record yet">
          Contact {user.organization.name} and ask them to link your portal account to your patient record. Your health record will then appear here.
        </Alert>
      </>
    );
  }

  const freeText = record ? ([["Allergies", record.patient.allergies], ["Medications", record.patient.medications], ["Medical history", record.patient.medicalHistory]] as const).filter(([, value]) => value) : [];

  return (
    <>
      <PageHeader
        eyebrow="My care"
        title="My health record"
        description="What your care team has on file. If something looks wrong, send them a message."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/dashboard/patients/${user.patientId}`} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-muted">Visits and insurance</Link>
            <Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} loading={downloading} onClick={() => void download()}>Download my record</Button>
          </div>
        }
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!record ? !error && <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading your health record" /></div> : (
        <div className="space-y-6">
          <HealthItems items={record.items} />
          {freeText.length > 0 && (
            <Card title="Other history on file">
              <dl className="space-y-3 text-sm">
                {freeText.map(([label, value]) => (
                  <div key={label}><dt className="font-semibold text-ink">{label}</dt><dd className="whitespace-pre-wrap text-ink-muted">{value}</dd></div>
                ))}
              </dl>
            </Card>
          )}
          <LabOrders labs={record.labs} />
          <Card
            title="My details"
            actions={<Button size="sm" variant="secondary" icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => setEditing(true)}>Edit</Button>}
          >
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {DETAILS.map(({ key, label }) => (
                <div key={key}><dt className="text-xs text-ink-muted">{label}</dt><dd className="text-ink">{record.patient[key] || "Not recorded"}</dd></div>
              ))}
              <div><dt className="text-xs text-ink-muted">Text reminders</dt><dd className="text-ink">{record.patient.smsOptIn ? "On" : "Off"}</dd></div>
            </dl>
          </Card>
        </div>
      )}
      {editing && record && (
        <DetailsDialog
          details={record.patient}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setRecord(saved);
            setEditing(false);
          }}
        />
      )}
    </>
  );
}

function DetailsDialog({ details, onClose, onSaved }: { details: MyDetails; onClose: () => void; onSaved: (record: MyHealthRecord) => void }) {
  const [form, setForm] = useState(() => Object.fromEntries(DETAILS.map(({ key }) => [key, details[key] ?? ""])) as Record<TextKey, string>);
  const [texts, setTexts] = useState(details.smsOptIn);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    // Only a number that was changed is checked, so one saved earlier can stay as it is.
    for (const key of ["phone", "emergencyContactPhone"] as const) {
      const problem = form[key] !== (details[key] ?? "") ? phoneError(form[key]) : undefined;
      if (problem) return setError(`${key === "phone" ? "Phone" : "Emergency contact's phone"}: ${problem}`);
    }
    setSaving(true);
    setError("");
    try {
      onSaved(await updateMyDetails({ ...form, smsOptIn: texts }));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Your details couldn't be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="My details"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
        {DETAILS.map(({ key, label, max }) => key === "phone" || key === "emergencyContactPhone" ? (
          <PhoneField
            key={key}
            label={label}
            value={form[key]}
            onChange={(value) => {
              setForm({ ...form, [key]: value });
              // Agreeing to texts is for one number, so a new number asks again.
              if (key === "phone") setTexts(false);
            }}
          />
        ) : (
          <TextField
            key={key}
            label={label}
            maxLength={max}
            value={form[key]}
            onChange={(event) => setForm({ ...form, [key]: event.target.value })}
          />
        ))}
        <div className="sm:col-span-2">
          <Toggle checked={texts} onChange={setTexts} label="Text me appointment reminders at the phone number above" />
          <p className="mt-1 text-xs text-ink-muted">Message and data rates may apply. Reply STOP to any text to stop them. If you change your number, turn this on again to agree for the new one.</p>
        </div>
      </div>
    </Dialog>
  );
}
