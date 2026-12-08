// Doctor portal › Encounters
// Part of this tab: Encounter list shared by the doctor's encounters page and the billing coding queue.
"use client";

import Link from "next/link";
import StatusBadge from "@/app/components/ui/StatusBadge";
import type { EncounterSummary } from "@/app/lib/api-client";
import { CODING_STATUS, ENCOUNTER_STATUS } from "@/app/lib/labels";
import { formatDateTimeIn } from "@/app/lib/zoned-time";

/** Encounter list shared by the doctor's encounters page and the billing coding queue. */
export default function EncounterTable({ rows, timeZone, showProvider = false }: { rows: EncounterSummary[]; timeZone: string; showProvider?: boolean }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className="px-5 py-2.5 font-semibold sm:px-6">Patient</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Date of service</th>
            {showProvider && <th scope="col" className="px-3 py-2.5 font-semibold">Clinician</th>}
            <th scope="col" className="px-3 py-2.5 font-semibold">Codes</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => {
            const status = row.status === "OPEN" ? ENCOUNTER_STATUS.OPEN : CODING_STATUS[row.codingStatus];
            return (
              <tr key={row.id} className="hover:bg-surface-muted/60">
                <td className="px-5 py-3 sm:px-6">
                  <Link href={`/dashboard/encounters/${row.id}`} className="font-semibold text-ink hover:text-brand-blue">
                    {row.patient.firstName} {row.patient.lastName}
                  </Link>
                  {row.chiefComplaint && <span className="block max-w-xs truncate text-xs text-ink-muted">{row.chiefComplaint}</span>}
                </td>
                <td className="px-3 py-3 text-ink">{formatDateTimeIn(row.serviceAt, timeZone)}</td>
                {showProvider && <td className="px-3 py-3 text-ink">{row.provider.fullName}</td>}
                <td className="px-3 py-3 text-ink-muted">{row.diagnosisCount} dx · {row.procedureCount} px</td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    {row.openQueries > 0 && <StatusBadge tone="warning">{row.openQueries} open question{row.openQueries === 1 ? "" : "s"}</StatusBadge>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
