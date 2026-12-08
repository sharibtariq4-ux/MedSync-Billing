// Shared by several portals › Patients › Detail › Disclosures · route /dashboard/patients/[id]/disclosures
// Page: The "Disclosures" page. When and why this patient's information was shared outside the practice.
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus, Printer } from "lucide-react";
import { Labelled } from "@/app/components/clinical/HealthItems";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { addDisclosure, listDisclosures, voidDisclosure, type Disclosure } from "@/app/lib/health-client";
import { formatDate } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

export default function DisclosuresPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Disclosures />
    </Suspense>
  );
}

const Loading = () => <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading disclosures" /></div>;
const BLANK = { disclosedOn: "", recipient: "", recipientAddress: "", purpose: "", description: "" };

/** Who this patient's information was sent to, and why. */
function Disclosures() {
  const { id } = useParams<{ id: string }>();
  const [rows, setRows] = useState<Disclosure[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<Disclosure | null>(null);
  const [form, setForm] = useState(BLANK);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listDisclosures(id)
      .then((result) => !cancelled && setRows(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Disclosures could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function save(work: () => Promise<Disclosure[]>) {
    setSaving(true);
    setSaveError("");
    try {
      setRows(await work());
      setAdding(false);
      setVoiding(null);
      setForm(BLANK);
      setReason("");
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : "This couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Link href={`/dashboard/patients/${id}`} className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal print:hidden">← Patient record</Link>
      <PageHeader
        eyebrow="Privacy"
        title="Disclosures"
        description="When and why this patient's information was shared outside the practice. Patients can ask for this list. Ask your privacy officer what must be recorded: sharing for treatment, payment or your own operations usually isn't."
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="secondary" icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>Print</Button>
            <Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setAdding(true)}>Add</Button>
          </div>
        }
      />
      {error && <Alert tone="error">{error}</Alert>}
      {!rows ? !error && <Loading /> : (
        <Card>
          {!rows.length ? <p className="text-sm text-ink-muted">No disclosures recorded.</p> : (
            <ul className="divide-y divide-line">
              {rows.map((row) => (
                <li key={row.id} className={`flex items-start justify-between gap-4 py-3 text-sm ${row.voidedAt ? "print:hidden" : ""}`}>
                  <div className={row.voidedAt ? "text-ink-muted line-through" : "text-ink"}>
                    <p className="font-semibold">{formatDate(row.disclosedOn, { utc: true })} · {row.recipient}</p>
                    {row.recipientAddress && <p>{row.recipientAddress}</p>}
                    <p>{row.description}</p>
                    <p>Purpose: {row.purpose}</p>
                  </div>
                  {row.voidedAt
                    ? <span className="shrink-0 text-xs text-ink-muted">Voided: {row.voidReason}</span>
                    : <Button size="sm" variant="ghost" className="print:hidden" onClick={() => setVoiding(row)}>Void</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {adding && (
        <Dialog
          open
          title="Add a disclosure"
          onClose={() => setAdding(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              <Button loading={saving} disabled={!form.disclosedOn || !form.recipient.trim() || !form.purpose.trim() || !form.description.trim()} onClick={() => void save(() => addDisclosure(id, form))}>Save</Button>
            </>
          }
        >
          <div className="space-y-4">
            {saveError && <Alert tone="error">{saveError}</Alert>}
            <TextField label="Date sent" required type="date" value={form.disclosedOn} onChange={(event) => setForm({ ...form, disclosedOn: event.target.value })} />
            <TextField label="Who received it" required maxLength={200} value={form.recipient} onChange={(event) => setForm({ ...form, recipient: event.target.value })} />
            <TextField label="Their address, if known" maxLength={300} value={form.recipientAddress} onChange={(event) => setForm({ ...form, recipientAddress: event.target.value })} />
            <TextField label="Why it was sent" required maxLength={500} value={form.purpose} onChange={(event) => setForm({ ...form, purpose: event.target.value })} />
            <Labelled label="What was sent">
              <textarea className={fieldControlClass} rows={3} maxLength={1000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </Labelled>
          </div>
        </Dialog>
      )}
      {voiding && (
        <Dialog
          open
          size="sm"
          title="Void this entry"
          description="It stays in the list, crossed out, with your reason."
          onClose={() => setVoiding(null)}
          footer={<Button variant="danger" loading={saving} disabled={reason.trim().length < 3} onClick={() => void save(() => voidDisclosure(voiding.id, reason))}>Void entry</Button>}
        >
          {saveError && <div className="mb-4"><Alert tone="error">{saveError}</Alert></div>}
          <TextField label="Reason" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Dialog>
      )}
    </>
  );
}
