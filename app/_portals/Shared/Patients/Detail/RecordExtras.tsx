// Shared by several portals › Patients › Detail
// Part of this tab: Extra cards on the patient record: appointments and the patient portal invitation button.
"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Send } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { createInvitation, listAppointments, type Appointment } from "@/app/lib/api-client";
import { copyText } from "@/app/lib/clipboard";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABEL } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";

/** Upcoming and past visits for one chart (scoped by the API to what the caller may see). */
export function PatientAppointmentsCard({ patientId }: { patientId: string }) {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listAppointments({ patientId })
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        setLoadedAt(Date.now());
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Appointments could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const now = loadedAt;
  const upcoming = (items ?? []).filter((item) => new Date(item.endsAt).getTime() > now && !["CANCELLED", "NO_SHOW", "COMPLETED"].includes(item.status));
  const past = (items ?? []).filter((item) => !upcoming.includes(item)).reverse().slice(0, 10);

  return (
    <Card title="Appointments" description={user.role === "DOCTOR" ? "Visits on your schedule." : "Upcoming and recent visits."}>
      {error && <Alert tone="error">{error}</Alert>}
      {!items && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading…</p>}
      {items && !items.length && <p className="text-sm text-ink-muted">No appointments yet.</p>}
      {items && items.length > 0 && (
        <div className="grid gap-6 md:grid-cols-2">
          {([["Upcoming", upcoming], ["History", past]] as const).map(([label, list]) => (
            <div key={label}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">{label}</h3>
              {!list.length ? (
                <p className="text-sm text-ink-muted">None</p>
              ) : (
                <ul className="space-y-2">
                  {list.map((appointment) => (
                    <li key={appointment.id} className="flex items-start justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{formatDateTimeIn(appointment.startsAt, timeZone)}</p>
                        <p className="truncate text-xs text-ink-muted">{appointment.provider.fullName} · {VISIT_TYPE_LABEL[appointment.visitType]}</p>
                      </div>
                      <StatusBadge tone={APPOINTMENT_STATUS[appointment.status].tone}>{APPOINTMENT_STATUS[appointment.status].label}</StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Staff-only: issue a portal invitation linked to this existing chart. */
export function InviteToPortalButton({
  patientId,
  email,
  name,
  hasPortalAccount,
}: {
  patientId: string;
  email: string;
  name: string;
  hasPortalAccount: boolean;
}) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(email);
  const [url, setUrl] = useState("");
  const [emailed, setEmailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  if (!can("patients.invite")) return null;
  if (hasPortalAccount) return <StatusBadge tone="success">Portal account active</StatusBadge>;

  async function invite() {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())) return setError("Enter the patient's email address.");
    setSaving(true);
    try {
      const [firstName, ...rest] = name.split(" ");
      const result = await createInvitation({ email: address.trim().toLowerCase(), role: "PATIENT", patientId, firstName, lastName: rest.join(" ") || undefined });
      setEmailed(result.delivery === "EMAIL");
      setUrl(`${window.location.origin}${result.acceptPath}`);
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "The invitation could not be created.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" icon={<Send className="size-4" aria-hidden="true" />} onClick={() => setOpen(true)}>Invite to portal</Button>
      <Dialog
        open={open}
        onClose={() => { setOpen(false); setUrl(""); }}
        title={url ? "Portal invitation ready" : `Invite ${name} to the patient portal`}
        description={url ? "Give this link to the patient. It works once and expires in 7 days." : "Their portal account will be linked to this existing record."}
        footer={url ? <Button onClick={() => { setOpen(false); setUrl(""); }}>Done</Button> : (
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
            <Button loading={saving} loadingLabel="Creating…" onClick={() => void invite()}>Create invitation</Button>
          </>
        )}
      >
        {!url ? (
          <>
            <label htmlFor="portal-email" className="mb-1.5 block text-sm font-semibold text-ink">Patient email</label>
            <input id="portal-email" data-autofocus type="email" className={fieldControlClass} value={address} onChange={(e) => setAddress(e.target.value)} />
            <p className="mt-2 text-xs text-ink-muted">Confirm the address with the patient in person or by phone before sending.</p>
            {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <input readOnly aria-label="Invitation link" className={`${fieldControlClass} font-mono text-xs`} value={url} onFocus={(e) => e.target.select()} />
              <Button variant="secondary" icon={copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                onClick={() => void copyText(url).then(setCopied)}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div className="mt-4"><Alert tone="info">{emailed ? "We emailed this link to the patient. If it doesn't arrive, share it securely yourself." : "This link wasn't emailed, so share it securely, for example printed at the front desk."}</Alert></div>
          </>
        )}
      </Dialog>
    </>
  );
}
