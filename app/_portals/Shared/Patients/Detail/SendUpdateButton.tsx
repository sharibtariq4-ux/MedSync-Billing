// Shared by several portals › Patients › Detail
// Part of this tab: An important update to the patient, shown in their portal notifications (read/unread).
"use client";

import { useState } from "react";
import { Megaphone } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import TextField from "@/app/components/ui/TextField";
import { sendPatientUpdate } from "@/app/lib/frontdesk-client";

/** An important update to the patient, shown in their portal notifications (read/unread). */
export default function SendUpdateButton({ patientId, name }: { patientId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  function close() {
    setOpen(false);
    setTitle("");
    setBody("");
    setError("");
  }

  async function send() {
    setSaving(true);
    setError("");
    try {
      const sent = await sendPatientUpdate(patientId, { title: title.trim(), ...(body.trim() ? { message: body.trim() } : {}) });
      if (sent.delivered) {
        setResult(`Update sent to ${name}.`);
        close();
      } else setError(sent.reason ?? "The update couldn't be delivered.");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The update couldn't be sent.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => { setResult(""); setOpen(true); }} className="inline-flex items-center gap-1.5 rounded-md border border-line px-4 py-2 text-center text-sm hover:bg-surface-muted">
        <Megaphone className="size-4" aria-hidden="true" /> Send update
      </button>
      {result && <span role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{result}</span>}
      {open && (
        <Dialog
          open
          title={`Send an update to ${name}`}
          description="It appears in the patient's notifications in their portal. Don't include anything they shouldn't see."
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button loading={saving} disabled={title.trim().length < 2} onClick={() => void send()}>Send</Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            {error && <Alert tone="error">{error}</Alert>}
            <TextField label="Title" placeholder="Your lab results are ready" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
            <label className="block">
              <span className="mb-1 block font-semibold text-ink">Message (optional)</span>
              <textarea className="min-h-28 w-full rounded-xl border border-line bg-surface p-3 text-sm text-ink" maxLength={1000} value={body} onChange={(event) => setBody(event.target.value)} />
            </label>
          </div>
        </Dialog>
      )}
    </>
  );
}
