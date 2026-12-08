// Shared by several portals › Account › Settings › Calendar · route /dashboard/settings/calendar
// Page: A private iCal link so visits show up in Google Calendar, Apple Calendar or Outlook.
"use client";

import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTime } from "@/app/lib/labels";
import { deleteCalendarFeed, getCalendarFeed, rotateCalendarFeed } from "@/app/lib/scheduling-client";

/** A private iCal link so visits show up in Google Calendar, Apple Calendar or Outlook. */
export default function CalendarSettingsPage() {
  const { user } = useAuth();
  const isPatient = user.role === "PATIENT";
  const [status, setStatus] = useState<{ active: boolean; createdAt: string | null; lastUsedAt: string | null } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getCalendarFeed().then((result) => !cancelled && setStatus(result)).catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Could not load your calendar link."));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function create() {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const { token } = await rotateCalendarFeed();
      setLink(`${window.location.origin}/api/v1/calendar/${token}.ics`);
      setReload((value) => value + 1);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create a calendar link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Calendar subscription"
      description={isPatient
        ? "Add your upcoming visits to Google Calendar, Apple Calendar or Outlook. Changes and cancellations show up there automatically."
        : "See your schedule in Google Calendar, Apple Calendar or Outlook. It updates automatically, a few times an hour depending on your calendar app."}
    >
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <Alert tone="info">
          {isPatient
            ? "Events show the visit type, provider and location. Keep the link private: anyone who has it can see your visit times."
            : "To protect patient privacy, events never include patient names or reasons, only the visit type and provider. Keep the link private."}
        </Alert>
        {status?.active && !link && (
          <p className="text-ink">
            You have a link created {formatDateTime(status.createdAt)}{status.lastUsedAt ? `, last read by your calendar ${formatDateTime(status.lastUsedAt)}` : ""}.
            For security it can&apos;t be shown again; create a new one if you need it (the old one stops working).
          </p>
        )}
        {link && (
          <div className="rounded-xl border border-line p-3">
            <p className="break-all font-mono text-xs text-ink">{link}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy link"}</Button>
            </div>
            <p className="mt-2 text-xs text-ink-muted">In Google Calendar: Other calendars → From URL. In Apple Calendar: File → New Calendar Subscription. In Outlook: Add calendar → Subscribe from web.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => void create()}>{status?.active ? "Create a new link" : "Create calendar link"}</Button>
          {status?.active && <Button variant="secondary" onClick={async () => { await deleteCalendarFeed().catch(() => undefined); setLink(null); setReload((value) => value + 1); }}>Turn off</Button>}
        </div>
      </div>
    </Card>
  );
}
