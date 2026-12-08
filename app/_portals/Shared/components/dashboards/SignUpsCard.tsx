// Shared by several portals › shared parts › dashboards
// Part of this tab: Admin home: who is waiting, who is active, the newest sign-ups and the everyday buttons.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardCheck, IdCard, QrCode } from "lucide-react";
import Card from "@/app/components/ui/Card";
import { getPanelSummary, type PanelSummary } from "@/app/lib/accounts-client";
import { formatDate } from "@/app/lib/labels";
import { ROLE_LABELS } from "@/app/lib/roles";
import { StateBadge } from "@/app/_portals/Shared/components/PersonDetailsDialog";
import { SeeAll, Stat, StatGrid } from "@/app/_portals/Shared/components/dashboards/shared";

const button = "inline-flex h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink hover:bg-surface-muted";

/** Admin home: who is waiting, who is active, the newest sign-ups and the everyday buttons. */
export default function SignUpsCard() {
  const [summary, setSummary] = useState<PanelSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPanelSummary()
      .then((result) => !cancelled && setSummary(result))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // The rest of the home page still works if this part can't load.
  if (failed || !summary) return null;
  const { pending, active } = summary;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard/admin/panel?tab=approvals" className="medsync-primary-action inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white">
          <ClipboardCheck className="size-4" aria-hidden="true" /> Pending approvals{pending.total ? ` (${pending.total})` : ""}
        </Link>
        <Link href="/dashboard/admin/panel?tab=doctors" className={button}><IdCard className="size-4" aria-hidden="true" /> Create staff ID</Link>
        <Link href="/dashboard/patient-qr" className={button}><QrCode className="size-4" aria-hidden="true" /> Create patient + QR</Link>
      </div>
      <StatGrid>
        <Stat label="Waiting for approval" value={pending.total} hint={`${pending.DOCTOR} doctors · ${pending.BILLING_SPECIALIST} billers · ${pending.RECEPTIONIST} receptionists · ${pending.PATIENT} patients`} href="/dashboard/admin/panel?tab=approvals" tone="attention" />
        <Stat label="Active doctors" value={active.DOCTOR} href="/dashboard/admin/panel?tab=doctors" />
        <Stat label="Active staff" value={active.BILLING_SPECIALIST + active.RECEPTIONIST + active.ADMIN} hint={`${active.BILLING_SPECIALIST} billers · ${active.RECEPTIONIST} receptionists · ${active.ADMIN} admins`} href="/dashboard/admin/panel?tab=receptionists" />
        <Stat label="Active patient logins" value={active.PATIENT} hint={`${summary.unusedIds} staff IDs not used yet`} href="/dashboard/admin/panel?tab=patients" />
      </StatGrid>
      <Card title="Recent sign-ups" actions={<SeeAll href="/dashboard/admin/panel?tab=approvals">Pending approvals</SeeAll>}>
        {!summary.recent.length ? <p className="text-sm text-ink-muted">Nobody has signed up yet.</p> : (
          <ul className="divide-y divide-line">
            {summary.recent.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>
                  <span className="font-semibold text-ink" dir="auto">{row.name || "—"}</span>
                  <span className="ms-2 text-ink-muted">{ROLE_LABELS[row.role]}</span>
                  {row.memberCode && <span className="ms-2 font-mono text-xs text-brand-blue" dir="ltr">{row.memberCode}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-ink-muted">{formatDate(row.createdAt)}</span>
                  <StateBadge state={row.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
