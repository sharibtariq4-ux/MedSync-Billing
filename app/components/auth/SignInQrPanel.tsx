// Website › shared component (components › auth)
// What it does: Signing in by scanning a sign-in QR code.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, QrCode, RefreshCw, XCircle } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Spinner from "../ui/Spinner";
import StatusBadge from "../ui/StatusBadge";
import { fieldControlClass } from "../ui/TextField";
import { formatDateTime } from "../../lib/labels";
import { ROLE_LABELS } from "../../lib/roles";
import {
  createSignInQr,
  listSignInQrs,
  QR_LIFETIMES,
  revokeSignInQr,
  type CreatedQr,
  type QrCodeRow,
  type QrPerson,
  type QrStatus,
} from "../../lib/sign-in-qr-client";

const STATUS: Record<QrStatus, { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  ACTIVE: { label: "Active", tone: "success" },
  USED: { label: "Used", tone: "neutral" },
  REVOKED: { label: "Revoked", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "warning" },
};

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/**
 * Make, download and revoke sign-in QR codes. Without userId it's your own; with it, an
 * administrator manages one person of their hospital. Each code works once, for a short time,
 * and only opens that person's portal. Making a new one stops the old one.
 */
export default function SignInQrPanel({ userId }: { userId?: string }) {
  const [person, setPerson] = useState<QrPerson | null>(null);
  const [codes, setCodes] = useState<QrCodeRow[]>([]);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [minutes, setMinutes] = useState<number>(QR_LIFETIMES[0].minutes);
  const [made, setMade] = useState<CreatedQr | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await listSignInQrs(userId);
      setPerson(result.person);
      setCodes(result.codes);
      setLoadError("");
    } catch (error) {
      setLoadError(message(error));
    }
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    listSignInQrs(userId)
      .then((result) => {
        if (cancelled) return;
        setPerson(result.person);
        setCodes(result.codes);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(message(error));
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function make() {
    setBusy("make");
    setNotice(null);
    try {
      setMade(await createSignInQr({ userId, minutes }));
      await load();
    } catch (error) {
      setNotice({ tone: "error", text: message(error) });
    } finally {
      setBusy("");
    }
  }

  async function revoke(qrId?: string) {
    setBusy(qrId ?? "all");
    setNotice(null);
    try {
      const { revoked } = await revokeSignInQr({ userId, qrId });
      if (!qrId || made?.id === qrId) setMade(null);
      setNotice({ tone: "success", text: revoked ? "Revoked. That QR code no longer signs anyone in." : "There was no active QR code to revoke." });
      await load();
    } catch (error) {
      setNotice({ tone: "error", text: message(error) });
    } finally {
      setBusy("");
    }
  }

  if (loadError) return <Alert tone="error" title="QR sign-in unavailable">{loadError}</Alert>;
  if (!person) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
        <Spinner size="sm" /> Loading…
      </p>
    );
  }

  const active = codes.filter((row) => row.status === "ACTIVE");
  const fileName = `medsync-sign-in-${(person.memberCode ?? person.role).toLowerCase()}.png`;

  return (
    <div className="space-y-4" data-sign-in-qr>
      <p className="text-sm leading-6 text-ink-muted">
        Scan with a phone camera to sign in to the {ROLE_LABELS[person.role]} portal as{" "}
        <span className="font-semibold text-ink" dir="auto">{person.name || person.memberCode}</span>
        {person.memberCode && <span dir="ltr"> ({person.memberCode})</span>} at <span dir="auto">{person.hospital}</span>.
        Each code works once and expires. Anyone holding it can sign in, so keep it private.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold text-ink">
          Works for
          <select className={`${fieldControlClass} mt-1.5 sm:w-40`} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
            {QR_LIFETIMES.map((option) => <option key={option.minutes} value={option.minutes}>{option.label}</option>)}
          </select>
        </label>
        <Button
          icon={active.length ? <RefreshCw className="size-4" aria-hidden="true" /> : <QrCode className="size-4" aria-hidden="true" />}
          loading={busy === "make"}
          disabled={Boolean(busy)}
          onClick={() => void make()}
        >
          {active.length ? "Make a new QR code" : "Make QR code"}
        </Button>
        {active.length > 0 && (
          <Button variant="danger" icon={<XCircle className="size-4" aria-hidden="true" />} loading={busy === "all"} disabled={Boolean(busy)} onClick={() => void revoke()}>
            Revoke
          </Button>
        )}
      </div>
      {active.length > 0 && !made && <p className="text-xs text-ink-muted">Making a new code stops the current one.</p>}

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {made && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line p-4 text-center" data-sign-in-qr-made>
          {/* A data URL made by the API; next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={made.image} alt={`Sign-in QR code for ${made.person.name || made.person.memberCode}`} width={240} height={240} className="rounded-xl bg-white p-2" />
          <p className="text-sm text-ink">
            Works once, until <span className="font-semibold">{formatDateTime(made.expiresAt)}</span>.
          </p>
          <p className="text-xs text-ink-muted">This picture is shown only now. If you lose it, make a new one.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <a
              href={made.image}
              download={fileName}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              <Download className="size-4" aria-hidden="true" /> Download PNG
            </a>
            <Button variant="ghost" onClick={() => setMade(null)}>Hide</Button>
          </div>
        </div>
      )}

      {codes.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">Recent codes</h3>
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {codes.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="text-ink-muted">
                  Made {formatDateTime(row.createdAt)}
                  {row.status === "ACTIVE" && <> · until {formatDateTime(row.expiresAt)}</>}
                  {row.status === "USED" && <> · used {formatDateTime(row.usedAt)}</>}
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</StatusBadge>
                  {row.status === "ACTIVE" && (
                    <Button size="sm" variant="ghost" className="text-red-600" loading={busy === row.id} disabled={Boolean(busy)} onClick={() => void revoke(row.id)}>
                      Revoke
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
