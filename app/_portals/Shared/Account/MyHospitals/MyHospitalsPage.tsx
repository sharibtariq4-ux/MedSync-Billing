// Shared by several portals › Account › My Hospitals · route /dashboard/hospitals
// Page: The hospitals this person uses, and joining another one by email, code or QR.
"use client";

import { useEffect, useState, useSyncExternalStore, type SubmitEvent } from "react";
import { Building2 } from "lucide-react";
import QrScanner from "@/app/components/QrScanner";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField from "@/app/components/ui/TextField";
import { joinHospital, listMyHospitals, switchHospital, type HospitalLookup, type MyHospital } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { Localized, useT } from "@/app/lib/language";
import { workspaceHome } from "@/app/lib/roles";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const noUpdates = () => () => undefined;
const readHash = () => decodeURIComponent(window.location.hash.slice(1));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/** The hospitals this person uses, and joining another one by email, code or QR. */
export default function HospitalsPage() {
  const t = useT();
  const { user } = useAuth();
  const linkCode = useSyncExternalStore(noUpdates, readHash, () => "");
  const [hospitals, setHospitals] = useState<MyHospital[] | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const canJoin = user.role === "PATIENT" || user.role === "DOCTOR";
  const isPatient = user.role === "PATIENT";

  useEffect(() => {
    let cancelled = false;
    listMyHospitals().then((rows) => !cancelled && setHospitals(rows)).catch((loadError: unknown) => !cancelled && setError(messageOf(loadError)));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function open(id: string) {
    setBusy(id);
    setError("");
    try {
      const { user: next } = await switchHospital(id);
      // A full reload, so nothing from the last hospital stays on the screen.
      window.location.assign(workspaceHome(next.role));
    } catch (switchError) {
      setError(messageOf(switchError));
      setBusy("");
    }
  }

  async function join(input: HospitalLookup) {
    setBusy("join");
    setError("");
    setNotice("");
    try {
      const result = await joinHospital(input);
      setNotice(
        result.status === "JOINED"
          ? `${t("You joined")} ${result.hospital.name}.${result.appointmentCode ? ` ${result.appointmentCode}` : ""}`
          : `${t("Your request was sent to")} ${result.hospital.name}. ${t("The Admin needs to approve it.")}`,
      );
      setEmail("");
      setCode("");
      // The code has been used, so it shouldn't stay in the address bar.
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      setReload((value) => value + 1);
    } catch (joinError) {
      setError(messageOf(joinError));
    } finally {
      setBusy("");
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.trim()) void join({ hospitalCode: code.trim() });
    else if (email.trim()) void join({ hospitalEmail: email.trim() });
    else setError(t("Enter the hospital email or code."));
  }

  return (
    <Localized>
      <PageHeader title={t("My Hospitals")} description={t("Choose a hospital first. You then see only that hospital's doctors, appointments and chats.")} />
      {error && <div className="mb-4"><Alert tone="error">{t(error)}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {!hospitals ? !error && <div className="flex justify-center py-12 text-brand-blue"><Spinner label={t("My Hospitals")} /></div> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {hospitals.map((hospital) => (
            <li key={hospital.id} className={`rounded-2xl border bg-surface p-5 ${hospital.current ? "border-brand-blue" : "border-line"}`}>
              <Building2 className="size-8 text-teal" aria-hidden="true" />
              <h2 className="mt-3 font-semibold text-ink" dir="auto">{hospital.name}</h2>
              <div className="mt-4">
                {hospital.current ? <StatusBadge tone="success">{t("Open now")}</StatusBadge>
                  : hospital.status === "ACTIVE" ? <Button fullWidth loading={busy === hospital.id} disabled={Boolean(busy)} onClick={() => void open(hospital.id)}>{t("Open")}</Button>
                    : hospital.status === "PENDING_APPROVAL" ? <StatusBadge tone="warning">{t("Waiting for approval")}</StatusBadge>
                      : <StatusBadge tone="danger">{t("Access is off")}</StatusBadge>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canJoin && (
        <div className="mt-6">
          <Card title={t("Join another hospital")} description={t(isPatient ? "Use any one: the hospital email, the hospital code or your QR code." : "Enter the hospital email or code. The Admin needs to approve it.")}>
            <div className="grid gap-6 lg:grid-cols-2">
              <form noValidate onSubmit={submit} className="space-y-4">
                <TextField label={t("Hospital email")} type="email" dir="ltr" maxLength={254} autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
                <TextField label={t("Hospital code")} dir="ltr" maxLength={40} autoComplete="off" autoCapitalize="characters" placeholder="SHIFA-123" value={code} onChange={(event) => setCode(event.target.value)} />
                <Button type="submit" loading={busy === "join"} disabled={Boolean(busy)}>{t("Send request")}</Button>
              </form>
              {isPatient && (
                <div className="space-y-4">
                  {linkCode && <Button fullWidth loading={busy === "join"} disabled={Boolean(busy)} onClick={() => void join({ qrCode: linkCode })}>{t("Use the QR code I scanned")}</Button>}
                  <QrScanner disabled={Boolean(busy)} onScan={(value) => void join({ qrCode: value })} />
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </Localized>
  );
}
