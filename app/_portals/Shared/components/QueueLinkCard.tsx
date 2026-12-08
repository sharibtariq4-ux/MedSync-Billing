// Shared by several portals › shared parts
// Part of this tab: The waiting-list link and QR code, with the patient ID and instructions, ready to hand over.
"use client";

import { useState } from "react";
import { Copy, Download, MessageCircle, Printer, TriangleAlert } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import { copyText } from "@/app/lib/clipboard";
import type { QueueLink } from "@/app/lib/frontdesk-client";

/** Shown when the link only opens on this computer, so nobody prints a QR code that phones can't use. */
export function PhoneWarning() {
  return (
    <Alert tone="warning">
      <span className="inline-flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          This link uses <b>localhost</b>, so it only opens on this computer. A phone that scans it won&apos;t find the page.
          Set <code>PUBLIC_APP_URL</code> in <code>backend/.env</code> to the address phones can open (your website&apos;s address, or this
          computer&apos;s Wi-Fi address while testing), then make a new code.
        </span>
      </span>
    </Alert>
  );
}

/** The waiting-list link and QR code, with the patient ID and instructions, ready to hand over. */
export default function QueueLinkCard({ invite }: { invite: QueueLink }) {
  const [copied, setCopied] = useState(false);
  const message = [
    `${invite.hospital}: join today's waiting list.`,
    ...invite.instructions,
    invite.link,
  ].join("\n");

  return (
    <div className="space-y-4" data-queue-link>
      {!invite.phoneReady && <PhoneWarning />}
      <div className="mx-auto max-w-sm rounded-3xl border border-line bg-white p-6 text-center text-slate-900 print:border-0">
        <p className="text-lg font-bold" dir="auto">{invite.hospital}</p>
        <p className="text-sm text-slate-600">Waiting list</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- A generated picture that's already in the page. */}
        <img src={invite.qrDataUrl} alt="Waiting-list QR code" className="mx-auto my-4 size-60" />
        {invite.patient ? (
          <>
            <p className="font-semibold" dir="auto">{invite.patient.name}</p>
            <p className="font-mono text-sm" dir="ltr">Patient ID: {invite.patient.memberCode ?? "—"}</p>
          </>
        ) : (
          <p className="text-sm font-semibold">For any patient of this hospital</p>
        )}
        <ol className="mt-3 list-decimal space-y-1 ps-5 text-start text-xs text-slate-700">
          {invite.instructions.map((line) => <li key={line}>{line}</li>)}
        </ol>
        <p className="mt-3 text-[11px] text-slate-500">Works until {new Date(invite.expiresAt).toLocaleString()}</p>
      </div>
      {invite.patient && !invite.patient.hasDateOfBirth && (
        <Alert tone="warning">This patient has no date of birth on file, so they can&apos;t confirm their details with the link. Add it to their record first.</Alert>
      )}
      <div className="grid gap-2 sm:grid-cols-4 print:hidden">
        <Button variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} onClick={async () => setCopied(await copyText(invite.link))}>{copied ? "Copied" : "Copy link"}</Button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
        >
          <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
        </a>
        <a href={invite.qrDataUrl} download={`waiting-list-${invite.patient?.memberCode ?? "hospital"}.png`} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">
          <Download className="size-4" aria-hidden="true" /> Download
        </a>
        <Button variant="secondary" icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>Print</Button>
      </div>
      <p className="break-all text-center font-mono text-xs text-ink-muted print:hidden" dir="ltr">{invite.link}</p>
    </div>
  );
}
