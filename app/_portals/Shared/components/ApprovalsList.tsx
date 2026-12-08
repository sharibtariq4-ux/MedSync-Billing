// Shared by several portals › shared parts
// Part of this tab: Sign-ups waiting for an answer.
"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { listApprovals, type Approval, type Reach } from "@/app/lib/accounts-client";
import { formatDate } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import PersonDetailsDialog from "@/app/_portals/Shared/components/PersonDetailsDialog";

const TABS: Array<{ key: "ALL" | ApiRole; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "DOCTOR", label: "Doctors" },
  { key: "BILLING_SPECIALIST", label: "Billers" },
  { key: "RECEPTIONIST", label: "Receptionists" },
  { key: "PATIENT", label: "Patients" },
];

/**
 * Sign-ups waiting for an answer. Administrators see every role (tabs); receptionists see
 * patients only. "View details" opens the whole sign-up and the answers.
 */
export default function ApprovalsList({ reach, organizationId, search = "", onCountChange }: {
  reach: Reach;
  organizationId?: string;
  search?: string;
  /** The number waiting, for a badge. */
  onCountChange?: (count: number) => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<Approval[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"ALL" | ApiRole>("ALL");
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listApprovals(reach, organizationId ? { organizationId } : {})
      .then((result) => {
        if (cancelled) return;
        setRows(result);
        setError("");
        onCountChange?.(result.length);
      })
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The list couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reach, organizationId, version, onCountChange]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (rows ?? []).filter((row) =>
      (tab === "ALL" || row.role === tab) && (!term || `${row.name} ${row.memberCode ?? ""} ${row.phone ?? ""}`.toLowerCase().includes(term)));
  }, [rows, tab, search]);
  const countFor = (key: "ALL" | ApiRole) => (rows ?? []).filter((row) => key === "ALL" || row.role === key).length;

  return (
    <Localized className="space-y-4">
      {reach === "panel" && (
        <div role="tablist" aria-label={t("Pending approvals")} className="flex flex-wrap gap-2">
          {TABS.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} onClick={() => setTab(item.key)}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold ${tab === item.key ? "border-brand-blue bg-brand-blue text-white" : "border-line bg-surface text-ink-muted hover:text-ink"}`}>
              {t(item.label)} <span className="ms-1 opacity-80">({countFor(item.key)})</span>
            </button>
          ))}
        </div>
      )}
      {message && <Alert tone="success">{t(message)}</Alert>}
      {error && <Alert tone="error">{t(error)}</Alert>}
      {!rows && !error && <div className="flex justify-center py-10 text-brand-blue"><Spinner label={t("Loading")} /></div>}
      {rows && !shown.length && <EmptyState title={t("Nothing is waiting.")} description={t("New sign-ups appear here until someone answers them.")} />}
      {shown.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-180 text-left text-sm">
            <thead className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3">{t("Name")}</th>
                <th scope="col" className="px-4 py-3">{t("Role")}</th>
                <th scope="col" className="px-4 py-3">{t("ID")}</th>
                <th scope="col" className="px-4 py-3">{t("Phone")}</th>
                <th scope="col" className="px-4 py-3">{t("Signed up")}</th>
                <th scope="col" className="px-4 py-3 text-right"><span className="sr-only">{t("Actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink" dir="auto">{row.name || "—"}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {row.changesRequested && <StatusBadge tone="info">{t("Changes asked")}</StatusBadge>}
                      {row.resubmittedAt && !row.changesRequested && <StatusBadge tone="info">{t("Sent again")}</StatusBadge>}
                      {row.idMismatch.length > 0 && <StatusBadge tone="warning">{t("Doesn't match the ID")}</StatusBadge>}
                      {!row.emailVerified && <StatusBadge tone="neutral">{t("Email not verified")}</StatusBadge>}
                      {row.joiningAnotherHospital && <StatusBadge tone="info">{t("Joining one more hospital")}</StatusBadge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink">{t(ROLE_LABELS[row.role])}</td>
                  <td className="px-4 py-3 font-mono text-brand-blue" dir="ltr">{row.memberCode ?? "—"}</td>
                  <td className="px-4 py-3 text-ink" dir="ltr">{row.phone ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-muted">{formatDate(row.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="secondary" icon={<Eye className="size-4" aria-hidden="true" />} onClick={() => { setMessage(""); setOpen(row.id); }}>{t("View details")}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <PersonDetailsDialog
          reach={reach}
          personId={open}
          onClose={() => setOpen(null)}
          onChanged={(text) => { setOpen(null); setMessage(text); setVersion((value) => value + 1); }}
        />
      )}
    </Localized>
  );
}
