// Admin portal › Panel
// Part of this tab: Every staff ID the hospital made: who it was for, whether it was used, and when it stops working.
"use client";

import { useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import EmptyState from "@/app/components/ui/EmptyState";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { deleteMemberId, listIssuedIds, type IdStatus, type IssuedId } from "@/app/lib/accounts-client";
import { copyText } from "@/app/lib/clipboard";
import { formatDate } from "@/app/lib/labels";
import { useT } from "@/app/lib/language";
import { portalForRole, portalRegisterPath } from "@/app/lib/portals";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import ShareIdButtons from "@/app/_portals/Shared/components/ShareIdButtons";
import { ConfirmDialog, Loading, usePanelData, type Confirm, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

const STATUS: Record<IdStatus, { label: string; tone: "info" | "success" | "neutral" | "danger" }> = {
  UNUSED: { label: "Unused", tone: "info" },
  USED: { label: "Used", tone: "success" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  REVOKED: { label: "Revoked", tone: "danger" },
};
const ROLES: ApiRole[] = ["DOCTOR", "BILLING_SPECIALIST", "RECEPTIONIST", "ADMIN"];

/** Every staff ID the hospital made: who it was for, whether it was used, and when it stops working. */
export default function IdsTab({ context }: { context: PanelContext }) {
  const t = useT();
  const [role, setRole] = useState<"" | ApiRole>("");
  const [status, setStatus] = useState<"" | IdStatus>("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [message, setMessage] = useState("");
  const query = { ...(role ? { role } : {}), ...(status ? { status } : {}), ...(context.query.organizationId ? { organizationId: context.query.organizationId } : {}) };
  const { data, error, reload } = usePanelData(JSON.stringify(query), () => listIssuedIds(query));
  const term = (context.query.q ?? "").toLowerCase();
  const rows = (data ?? []).filter((row) => !term || `${row.code} ${row.expected.firstName ?? ""} ${row.expected.lastName ?? ""} ${row.usedBy?.name ?? ""} ${row.note ?? ""}`.toLowerCase().includes(term));

  async function copy(row: IssuedId) {
    const link = `${window.location.origin}${portalRegisterPath(portalForRole(row.role).slug)}`;
    const text = [`Your MedSync ${ROLE_LABELS[row.role]} ID: ${row.code}`, `Hospital: ${row.hospital.name}`, row.hospital.joinCode ? `Hospital code: ${row.hospital.joinCode}` : null, `Sign up here: ${link}`].filter(Boolean).join("\n");
    setMessage((await copyText(text)) ? "Copied." : "Copying didn't work. Select the ID and copy it yourself.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-semibold text-ink">{t("Role")}
          <select className={`${fieldControlClass} mt-1.5 sm:w-52`} value={role} onChange={(event) => setRole(event.target.value as "" | ApiRole)}>
            <option value="">{t("All")}</option>
            {ROLES.map((row) => <option key={row} value={row}>{t(ROLE_LABELS[row])}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold text-ink">{t("Status")}
          <select className={`${fieldControlClass} mt-1.5 sm:w-44`} value={status} onChange={(event) => setStatus(event.target.value as "" | IdStatus)}>
            <option value="">{t("All")}</option>
            {(Object.keys(STATUS) as IdStatus[]).map((row) => <option key={row} value={row}>{t(STATUS[row].label)}</option>)}
          </select>
        </label>
      </div>
      <p className="text-sm text-ink-muted">{t("To make a new ID, open the Doctors, Receptionists or Billers tab and choose Create ID. Patient IDs are made on the Patient QR page.")}</p>
      {message && <Alert tone="success">{t(message)}</Alert>}
      {!data ? <Loading error={error} /> : !rows.length ? <EmptyState title={t("No IDs were found.")} description={t("Try another filter.")} /> : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-200 text-left text-sm">
            <thead className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3">{t("ID")}</th>
                <th scope="col" className="px-4 py-3">{t("Role")}</th>
                <th scope="col" className="px-4 py-3">{t("Status")}</th>
                <th scope="col" className="px-4 py-3">{t("For")}</th>
                <th scope="col" className="px-4 py-3">{t("Used by")}</th>
                <th scope="col" className="px-4 py-3">{t("Works until")}</th>
                <th scope="col" className="px-4 py-3 text-right"><span className="sr-only">{t("Actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.code}>
                  <td className="px-4 py-3 font-mono font-bold text-brand-blue" dir="ltr">{row.code}</td>
                  <td className="px-4 py-3 text-ink">{t(ROLE_LABELS[row.role])}{context.isSuperAdmin && <span className="block text-xs text-ink-muted" dir="auto">{row.hospital.name}</span>}</td>
                  <td className="px-4 py-3"><StatusBadge tone={STATUS[row.status].tone}>{t(STATUS[row.status].label)}</StatusBadge></td>
                  <td className="px-4 py-3 text-ink" dir="auto">
                    {[row.expected.firstName, row.expected.lastName].filter(Boolean).join(" ") || "—"}
                    {row.expected.phone && <span className="block text-xs text-ink-muted" dir="ltr">{row.expected.phone}</span>}
                    {row.note && <span className="block text-xs text-ink-muted">{row.note}</span>}
                  </td>
                  <td className="px-4 py-3 text-ink" dir="auto">{row.usedBy ? <>{row.usedBy.name}{row.usedAt && <span className="block text-xs text-ink-muted">{formatDate(row.usedAt)}</span>}</> : "—"}</td>
                  <td className="px-4 py-3 text-ink-muted" dir="ltr">{row.expiresAt ? formatDate(row.expiresAt) : "—"}</td>
                  <td className="px-4 py-3">
                    {row.status === "UNUSED" && (
                      <span className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden="true" />} onClick={() => void copy(row)}>{t("Copy")}</Button>
                        <ShareIdButtons code={row.code} phone={row.expected.phone} />
                        <Button size="sm" variant="danger" icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => setConfirm({ title: "Revoke this ID?", text: "Nobody can sign up with it, and it's never given to anyone else.", action: "Revoke ID", danger: true, run: () => deleteMemberId(row.code) })}>{t("Revoke")}</Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} onDone={() => { setConfirm(null); setMessage("The ID was revoked."); reload(); }} />}
    </div>
  );
}
