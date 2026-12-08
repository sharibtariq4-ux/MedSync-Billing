// Shared by several portals › Patients › Detail
// Part of this tab: Front desk and admins: a password link or unlock for the patient's login, and a new QR code.
"use client";

import Link from "next/link";
import { useState } from "react";
import { KeyRound, QrCode } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import { getChartAccount } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import PersonDetailsDialog from "@/app/_portals/Shared/components/PersonDetailsDialog";

/** Front desk and admins: a password link or unlock for the patient's login, and a new QR code. */
export default function SignInHelp({ patientId, hasPortalAccount }: { patientId: string; hasPortalAccount: boolean }) {
  const { can } = useAuth();
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (!can("patients.invite")) return null;

  async function open() {
    setBusy(true);
    setMessage(null);
    try {
      const { userId: found } = await getChartAccount(patientId);
      if (found) setUserId(found);
      else setMessage({ tone: "error", text: "This patient doesn't have a login yet." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {hasPortalAccount ? (
        <Button size="sm" variant="secondary" loading={busy} icon={<KeyRound className="size-4" aria-hidden="true" />} onClick={() => void open()}>Sign-in help</Button>
      ) : (
        <Link href={`/dashboard/patient-qr?patient=${encodeURIComponent(patientId)}`} className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-sm hover:bg-surface-muted">
          <QrCode className="size-4" aria-hidden="true" /> New QR code
        </Link>
      )}
      {message && <div className="w-full"><Alert tone={message.tone}>{message.text}</Alert></div>}
      {userId && (
        <PersonDetailsDialog reach="patients" personId={userId} onClose={() => setUserId(null)}
          onChanged={(text) => { setUserId(null); setMessage({ tone: "success", text }); }} />
      )}
    </>
  );
}
