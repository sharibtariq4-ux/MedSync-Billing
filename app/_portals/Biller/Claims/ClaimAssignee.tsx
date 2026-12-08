// Biller portal › Claims
// Part of this tab: Who is working this claim; it shows in their "My work" list.
"use client";

import { useEffect, useState } from "react";
import Card from "@/app/components/ui/Card";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { assignClaim, listClaimAssignees, type Claim } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useSaveState } from "@/app/lib/hooks/useSaveState";

type Assignee = Awaited<ReturnType<typeof listClaimAssignees>>[number];

/** Who is working this claim; it shows in their "My work" list. */
export default function ClaimAssignee({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const { user, can } = useAuth();
  const canAssign = can("claims.write");
  const [people, setPeople] = useState<Assignee[] | null>(null);
  const save = useSaveState("Assignment saved.");

  useEffect(() => {
    if (canAssign) listClaimAssignees().then(setPeople).catch(() => setPeople([]));
  }, [canAssign]);

  const assign = async (assignedToId: string) => {
    const updated = await save.run(() => assignClaim(claim.id, assignedToId));
    if (updated) onChange(updated);
  };

  return (
    <Card title="Assigned to">
      {!canAssign ? (
        <p className="text-sm text-ink">{claim.assignedTo?.name ?? "Unassigned"}</p>
      ) : (
        <>
          <label htmlFor="claim-assignee" className="sr-only">Assign this claim</label>
          <select
            id="claim-assignee"
            className={fieldControlClass}
            value={claim.assignedTo?.id ?? ""}
            disabled={!people || save.saving}
            onChange={(event) => void assign(event.target.value)}
          >
            <option value="">Unassigned</option>
            {claim.assignedTo && !people?.some((person) => person.id === claim.assignedTo!.id) && (
              <option value={claim.assignedTo.id}>{claim.assignedTo.name ?? "Current assignee"}</option>
            )}
            {people?.map((person) => (
              <option key={person.id} value={person.id}>
                {[person.firstName, person.lastName].filter(Boolean).join(" ") || "Unnamed user"}
                {person.id === user.id ? " (you)" : ""}
              </option>
            ))}
          </select>
          {claim.assignedTo?.id !== user.id && (
            <button type="button" onClick={() => void assign(user.id)} disabled={save.saving} className="mt-2 text-sm font-semibold text-brand-blue hover:text-teal disabled:opacity-50">
              Assign to me
            </button>
          )}
          <p role={save.status === "error" ? "alert" : "status"} className="mt-2 min-h-5 text-sm">
            {save.status === "saved" && <span className="text-emerald-600">{save.message}</span>}
            {save.status === "error" && <span className="text-red-600">{save.message}</span>}
          </p>
        </>
      )}
    </Card>
  );
}
