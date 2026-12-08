// Biller portal › Claims › Detail · route /dashboard/billing/claims/[id]
// Page: One insurance claim: details, claim check, service lines, status actions and history.
"use client";

import Link from "next/link";
import AskMedBot from "@/app/components/ai/AskMedBot";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  approveClaim,
  closeClaim,
  correctClaim,
  getClaim,
  recordClaimResponse,
  recordClaimSubmission,
  updateClaimLines,
  validateClaim,
  type Claim,
  type PayerResponseType,
} from "@/app/lib/api-client";
import { NDC_UNITS } from "@/app/lib/billing-edi-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { celebrate } from "@/app/lib/effects";
import { APPEAL_STATUS, CLAIM_EVENT_SOURCE, CLAIM_STATUS, CLAIM_STATUS_GUIDE, PAYMENT_STATUS, formatDate, formatMoney } from "@/app/lib/labels";
import { formatDateTimeIn, todayIn } from "@/app/lib/zoned-time";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import ClaimAssignee from "@/app/_portals/Biller/Claims/ClaimAssignee";
import { AttachmentsCard, CoordinationCard } from "@/app/_portals/Biller/Claims/Detail/ClaimExtras";
import { InstitutionalCard } from "@/app/_portals/Biller/Claims/Detail/InstitutionalCard";
import { ReadinessCard } from "@/app/_portals/Biller/Claims/Readiness";

export default function ClaimPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading claim" /></div>}>
      <ClaimLoader />
    </Suspense>
  );
}

function ClaimLoader() {
  const { id } = useParams<{ id: string }>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getClaim(id)
      .then((result) => !cancelled && setClaim(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The claim could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <Alert tone="error" title="Claim unavailable">{error}</Alert>;
  if (!claim) return <div className="flex justify-center py-20 text-brand-blue"><Spinner label="Loading claim" /></div>;
  return <ClaimView claim={claim} onChange={setClaim} />;
}

function ClaimView({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const status = CLAIM_STATUS[claim.status];

  return (
    <>
      <Link href="/dashboard/billing/claims" className="mb-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">← Claims</Link>
      <PageHeader
        eyebrow={`Claim ${claim.claimNumber}`}
        title={`${claim.patient.firstName} ${claim.patient.lastName}`}
        description={`${claim.payerName}${claim.policy?.memberId ? ` · member ${claim.policy.memberId}` : ""} · service ${formatDate(claim.serviceDate)} · ${claim.provider.fullName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AskMedBot question={`Review claim ${claim.claimNumber}: explain its validation issues and status, and what to do next.`} />
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <IssuesCard claim={claim} />
          <LinesCard key={JSON.stringify(claim.lines)} claim={claim} onSaved={onChange} />
          <PaymentsCard claim={claim} />
          <HistoryCard claim={claim} timeZone={timeZone} />
        </div>
        <aside className="space-y-6">
          <ReadinessCard readiness={claim.readiness} />
          <ClaimAssignee claim={claim} onChange={onChange} />
          <BalanceCard claim={claim} />
          <ActionsCard claim={claim} timeZone={timeZone} onChange={onChange} />
          <InstitutionalCard key={`${claim.claimType}-${JSON.stringify(claim.institutional)}`} claim={claim} onChange={onChange} />
          <CoordinationCard claim={claim} onChange={onChange} />
          <AttachmentsCard claim={claim} onChange={onChange} />
          <DenialsCard claim={claim} />
          <Card title="Details">
            <dl className="space-y-2 text-sm">
              <Row term="Rendering provider">{claim.provider.fullName}{claim.provider.npi ? ` · NPI ${claim.provider.npi}` : ""}</Row>
              <Row term="Payer ID">{claim.payer?.payerCode ?? "Not set"}</Row>
              <Row term="Payer claim number">{claim.externalReference ?? "—"}</Row>
              <Row term="Submitted">{claim.submittedAt ? `${formatDate(claim.submittedAt)}${claim.submissionMethod === "MANUAL" ? " · recorded manually" : claim.submissionMethod === "EDI_FILE" ? ` · ${claim.claimType === "INSTITUTIONAL" ? "837I" : "837P"} file` : ""}` : "—"}</Row>
              {claim.approvedAt && <Row term="Approved">{formatDate(claim.approvedAt)}{claim.approvedBy ? ` by ${claim.approvedBy}` : ""}</Row>}
              {claim.closedReason && <Row term="Closed because">{claim.closedReason}</Row>}
            </dl>
            {claim.encounterId && (
              <Link href={`/dashboard/encounters/${claim.encounterId}`} className="mt-3 inline-block text-sm font-semibold text-brand-blue hover:text-teal">Open the encounter →</Link>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-muted">{term}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

function IssuesCard({ claim }: { claim: Claim }) {
  const editable = claim.can.validate;
  if (!editable && !claim.issues.length) return null;
  const errors = claim.issues.filter((issue) => issue.level === "error");
  return (
    <Card
      title="Claim check"
      description={
        claim.validatedAt
          ? `Checked ${formatDate(claim.validatedAt)}. Passing these checks doesn't guarantee the payer accepts or pays the claim.`
          : "Not checked yet."
      }
    >
      {!claim.issues.length ? (
        <p className="flex items-start gap-2 text-sm text-ink">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          No problems found.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {claim.issues.map((issue) => (
            <li key={`${issue.field}-${issue.message}`} className="flex items-start gap-2 text-sm">
              {issue.level === "error" ? (
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
              ) : (
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600" />
              )}
              <span className="text-ink"><span className="sr-only">{issue.level === "error" ? "Must fix: " : "Review: "}</span>{issue.message}</span>
            </li>
          ))}
        </ul>
      )}
      {errors.length > 0 && editable && (
        <p className="mt-3 text-xs text-ink-muted">Fix these where they live (patient record, provider, organization or billing settings), then run the check again.</p>
      )}
    </Card>
  );
}

type LineDraft = { id: string; chargeAmount: string; units: string; modifiers: string; placeOfService: string; ndcCode: string; ndcUnit: string; ndcQuantity: string; revenueCode: string };

function LinesCard({ claim, onSaved }: { claim: Claim; onSaved: (claim: Claim) => void }) {
  const initial = claim.lines.map((line) => ({
    id: line.id,
    chargeAmount: line.chargeAmount,
    units: String(line.units),
    modifiers: line.modifiers.join(", "),
    placeOfService: line.placeOfService ?? "",
    ndcCode: line.ndc?.code ?? "",
    ndcUnit: line.ndc?.unit ?? "UN",
    ndcQuantity: line.ndc?.quantity == null ? "" : String(line.ndc.quantity),
    revenueCode: line.revenueCode ?? "",
  }));
  const [showNdc, setShowNdc] = useState<string[]>([]);
  const [draft, setDraft] = useState<LineDraft[]>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const editable = claim.can.editLines;
  const institutional = claim.claimType === "INSTITUTIONAL";
  const columns = institutional ? 7 : 6;

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(
        await updateClaimLines(
          claim.id,
          draft.map((line) => ({
            id: line.id,
            chargeAmount: Number(line.chargeAmount),
            units: Number(line.units),
            modifiers: line.modifiers.split(/[,\s]+/).filter(Boolean),
            placeOfService: line.placeOfService || undefined,
            ndcCode: line.ndcCode.trim(),
            ...(line.ndcCode.trim() ? { ndcUnit: line.ndcUnit, ndcQuantity: Number(line.ndcQuantity) } : {}),
            ...(institutional ? { revenueCode: line.revenueCode.trim() } : {}),
          })),
        ),
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The lines could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const update = (id: string, patch: Partial<LineDraft>) => setDraft((lines) => lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  return (
    <Card
      title="Service lines"
      description={`Diagnoses: ${claim.diagnoses.map((diagnosis) => `${diagnosis.sequence}. ${diagnosis.display}`).join(" · ") || "none"}`}
      actions={editable && dirty ? (
        <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(initial)}>Discard</Button>
          <Button size="sm" loading={saving} onClick={() => void save()}>Save and re-check</Button>
        </>
      ) : undefined}
    >
      <div className="-mx-5 overflow-x-auto sm:-mx-6">
        <table className="w-full min-w-180 text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th scope="col" className="px-5 py-2 font-semibold sm:px-6">#</th>
              {institutional && <th scope="col" className="px-3 py-2 font-semibold">Rev code</th>}
              <th scope="col" className="px-3 py-2 font-semibold">Service</th>
              <th scope="col" className="px-3 py-2 font-semibold">Dx</th>
              <th scope="col" className="px-3 py-2 font-semibold">Mod</th>
              <th scope="col" className="px-3 py-2 font-semibold">POS</th>
              <th scope="col" className="px-3 py-2 font-semibold">Units</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">Charge</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {claim.lines.map((line) => {
              const row = draft.find((item) => item.id === line.id)!;
              const drug = line.codeSystem === "HCPCS" && /^J/i.test(line.code);
              const ndcOpen = Boolean(line.ndc) || Boolean(row.ndcCode) || drug || showNdc.includes(line.id);
              return [
                <tr key={line.id}>
                  <td className="px-5 py-3 text-ink-muted sm:px-6">{line.lineNumber}</td>
                  {institutional && (
                    <td className="px-3 py-3">
                      {editable ? (
                        <input aria-label={`Revenue code for line ${line.lineNumber}`} className={`${inlineFieldClass} w-20 py-1.5 font-mono`} inputMode="numeric" maxLength={4} placeholder="0510" value={row.revenueCode} onChange={(event) => update(line.id, { revenueCode: event.target.value.replace(/\D/g, "") })} />
                      ) : (
                        <span className="font-mono text-ink">{line.revenueCode ?? "—"}</span>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <span className="font-mono font-semibold text-ink">{line.codeSystem} {line.code}</span>
                    <span className="block max-w-xs truncate text-xs text-ink-muted">{line.description}</span>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-ink">{line.diagnosisCodes.join(", ") || "—"}</td>
                  <td className="px-3 py-3">
                    {editable ? (
                      <input aria-label={`Modifiers for line ${line.lineNumber}`} className={`${inlineFieldClass} w-20 py-1.5 font-mono uppercase`} maxLength={14} value={row.modifiers} onChange={(event) => update(line.id, { modifiers: event.target.value.toUpperCase() })} />
                    ) : (
                      <span className="font-mono text-ink">{line.modifiers.join(", ") || "—"}</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {editable ? (
                      <input aria-label={`Place of service for line ${line.lineNumber}`} className={`${inlineFieldClass} w-14 py-1.5 font-mono`} maxLength={2} value={row.placeOfService} onChange={(event) => update(line.id, { placeOfService: event.target.value.replace(/\D/g, "") })} />
                    ) : (
                      <span className="font-mono text-ink">{line.placeOfService ?? "—"}</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {editable ? (
                      <input aria-label={`Units for line ${line.lineNumber}`} type="number" min={0.01} step={1} className={`${inlineFieldClass} w-20 py-1.5`} value={row.units} onChange={(event) => update(line.id, { units: event.target.value })} />
                    ) : (
                      <span className="text-ink">{line.units}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {editable ? (
                      <input aria-label={`Charge for line ${line.lineNumber}`} type="number" min={0} step={0.01} className={`${inlineFieldClass} w-28 py-1.5 text-right`} value={row.chargeAmount} onChange={(event) => update(line.id, { chargeAmount: event.target.value })} />
                    ) : (
                      <span className="text-ink">{formatMoney(line.chargeAmount)}</span>
                    )}
                  </td>
                </tr>,
                ndcOpen ? (
                  <tr key={`${line.id}-ndc`} className="bg-surface-muted/50">
                    <td />
                    <td colSpan={columns} className="px-3 py-2 text-xs">
                      {editable ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">Drug NDC</span>
                          <input
                            aria-label={`NDC for line ${line.lineNumber}`}
                            className={`${inlineFieldClass} w-36 py-1 font-mono`}
                            maxLength={13}
                            placeholder="0409-4888-02"
                            value={row.ndcCode}
                            onChange={(event) => update(line.id, { ndcCode: event.target.value.replace(/[^\d-]/g, "") })}
                          />
                          <select aria-label={`NDC unit for line ${line.lineNumber}`} className={`${inlineFieldClass} py-1`} value={row.ndcUnit} onChange={(event) => update(line.id, { ndcUnit: event.target.value })}>
                            {Object.entries(NDC_UNITS).map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}
                          </select>
                          <input
                            aria-label={`NDC quantity for line ${line.lineNumber}`}
                            type="number"
                            min={0.001}
                            step="any"
                            className={`${inlineFieldClass} w-24 py-1`}
                            placeholder="Qty"
                            value={row.ndcQuantity}
                            onChange={(event) => update(line.id, { ndcQuantity: event.target.value })}
                          />
                          <span className="text-ink-muted">{drug && !row.ndcCode ? "Most payers need the NDC from the vial for J-codes." : "Enter it as printed; it's converted to 11 digits."}</span>
                        </div>
                      ) : line.ndc ? (
                        <span className="text-ink">Drug NDC <span className="font-mono">{line.ndc.code}</span> · {line.ndc.unit} {line.ndc.quantity}</span>
                      ) : (
                        <span className="text-ink-muted">No NDC recorded.</span>
                      )}
                    </td>
                  </tr>
                ) : editable ? (
                  <tr key={`${line.id}-ndc`}>
                    <td />
                    <td colSpan={columns} className="px-3 pb-2">
                      <button type="button" className="text-xs font-semibold text-brand-blue hover:text-teal" onClick={() => setShowNdc((ids) => [...ids, line.id])}>+ Add drug NDC</button>
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
          <tfoot className="border-t border-line">
            <tr>
              <td colSpan={columns} className="px-5 py-3 text-right font-semibold text-ink sm:px-6">Total billed</td>
              <td className="px-3 py-3 text-right font-semibold text-ink">{formatMoney(claim.billedAmount)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
    </Card>
  );
}

function BalanceCard({ claim }: { claim: Claim }) {
  const f = claim.financials;
  return (
    <Card title="Balance" description="From posted payments only.">
      <dl className="space-y-2 text-sm">
        <Row term="Billed">{formatMoney(claim.billedAmount)}</Row>
        <Row term="Paid by payer">{formatMoney(f.payerPaid)}</Row>
        <Row term="Adjustments">{formatMoney(f.adjustments)}</Row>
        <Row term="Patient responsibility">{formatMoney(f.patientResponsibility)}</Row>
        <div className="border-t border-line pt-2">
          <Row term="Payer still owes"><span className="font-semibold">{formatMoney(f.insuranceBalance)}</span></Row>
        </div>
        <Row term="Patient paid">{formatMoney(f.patientPaid)}</Row>
        {Number(f.refunded) > 0 && <Row term="Refunded to patient">{formatMoney(f.refunded)}</Row>}
        <Row term={Number(f.patientBalance) < 0 ? "Patient credit" : "Patient owes"}><span className="font-semibold">{formatMoney(Math.abs(Number(f.patientBalance)))}</span></Row>
      </dl>
    </Card>
  );
}

type DialogKind = "submission" | "response" | "close" | null;

function ActionsCard({ claim, timeZone, onChange }: { claim: Claim; timeZone: string; onChange: (claim: Claim) => void }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<DialogKind>(null);
  const can = claim.can;
  const hasErrors = claim.issues.some((issue) => issue.level === "error");

  async function run(label: string, action: () => Promise<Claim>) {
    setPending(label);
    setError("");
    try {
      onChange(await action());
      setDialog(null);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The action could not be completed.");
    } finally {
      setPending(null);
    }
  }

  const any = can.validate || can.approve || can.recordSubmission || can.recordResponse.length > 0 || can.correct || can.close;
  if (!any) return null;

  return (
    <Card title="Next steps" description={`${CLAIM_STATUS_GUIDE[claim.status].meaning} ${CLAIM_STATUS_GUIDE[claim.status].next}`}>
      <div className="flex flex-col gap-2">
        {can.approve && (
          <Button fullWidth disabled={hasErrors || pending !== null} loading={pending === "approve"} onClick={() => void run("approve", () => approveClaim(claim.id).then((result) => (celebrate(), result)))}>
            Approve claim
          </Button>
        )}
        {can.recordSubmission && <Button fullWidth onClick={() => setDialog("submission")}>Record submission</Button>}
        {can.recordResponse.length > 0 && <Button fullWidth variant="secondary" onClick={() => setDialog("response")}>Record payer response</Button>}
        {can.correct && (
          <Button fullWidth variant="secondary" loading={pending === "correct"} disabled={pending !== null} onClick={() => void run("correct", () => correctClaim(claim.id))}>
            Correct and resubmit
          </Button>
        )}
        {can.validate && (
          <Button fullWidth variant="secondary" loading={pending === "validate"} disabled={pending !== null} onClick={() => void run("validate", () => validateClaim(claim.id))}>
            Run claim check
          </Button>
        )}
        {can.close && <Button fullWidth variant="ghost" className="text-red-600" disabled={pending !== null} onClick={() => setDialog("close")}>Close claim</Button>}
      </div>
      {can.recordSubmission && <p className="mt-3 text-xs text-ink-muted">{claim.electronicSubmission.reason}</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}

      {dialog === "submission" && (
        <SubmissionDialog timeZone={timeZone} pending={pending === "submission"} onClose={() => setDialog(null)} onSubmit={(input) => void run("submission", () => recordClaimSubmission(claim.id, input))} />
      )}
      {dialog === "response" && (
        <ResponseDialog
          types={can.recordResponse}
          timeZone={timeZone}
          pending={pending === "response"}
          onClose={() => setDialog(null)}
          onSubmit={(input) => void run("response", () => recordClaimResponse(claim.id, input))}
        />
      )}
      {dialog === "close" && (
        <CloseDialog pending={pending === "close"} onClose={() => setDialog(null)} onSubmit={(reason) => void run("close", () => closeClaim(claim.id, reason))} />
      )}
    </Card>
  );
}

function SubmissionDialog({
  timeZone,
  pending,
  onClose,
  onSubmit,
}: {
  timeZone: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: { channel: "PAYER_PORTAL" | "PAPER" | "OTHER"; submittedOn: string; reference?: string; note?: string }) => void;
}) {
  const today = todayIn(timeZone);
  const [channel, setChannel] = useState<"PAYER_PORTAL" | "PAPER" | "OTHER">("PAYER_PORTAL");
  const [submittedOn, setSubmittedOn] = useState(today);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Record submission"
      description="Record a claim you sent outside MedSync. MedSync doesn't send claims itself until a clearinghouse is connected."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={() => onSubmit({ channel, submittedOn, reference: reference.trim() || undefined, note: note.trim() || undefined })}>Record</Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block text-sm font-semibold text-ink">
          Sent by
          <select className={`${fieldControlClass} mt-1.5`} value={channel} onChange={(event) => setChannel(event.target.value as typeof channel)}>
            <option value="PAYER_PORTAL">Payer portal</option>
            <option value="PAPER">Paper (CMS-1500)</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Date sent
          <input type="date" max={today} className={`${fieldControlClass} mt-1.5`} value={submittedOn} onChange={(event) => setSubmittedOn(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Confirmation number <span className="font-normal text-ink-muted">(optional)</span>
          <input className={`${fieldControlClass} mt-1.5`} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Note <span className="font-normal text-ink-muted">(optional)</span>
          <input className={`${fieldControlClass} mt-1.5`} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
      </div>
    </Dialog>
  );
}

const RESPONSE_LABEL: Record<PayerResponseType, string> = {
  ACKNOWLEDGED: "Received by the payer",
  IN_ADJUDICATION: "In adjudication (processing)",
  REJECTED: "Rejected (not accepted for processing)",
  DENIED: "Denied",
};

function ResponseDialog({
  types,
  timeZone,
  pending,
  onClose,
  onSubmit,
}: {
  types: PayerResponseType[];
  timeZone: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: Parameters<typeof recordClaimResponse>[1]) => void;
}) {
  const today = todayIn(timeZone);
  const [type, setType] = useState<PayerResponseType>(types[0]);
  const [receivedOn, setReceivedOn] = useState(today);
  const [source, setSource] = useState("Payer portal");
  const [payerClaimNumber, setPayerClaimNumber] = useState("");
  const [reason, setReason] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [groupCode, setGroupCode] = useState("CO");
  const [deniedAmount, setDeniedAmount] = useState("");
  const [appealDueOn, setAppealDueOn] = useState("");
  const [error, setError] = useState("");
  const negative = type === "REJECTED" || type === "DENIED";

  function submit() {
    if (source.trim().length < 3) return setError("Say where the response came from.");
    if (negative && !reason.trim()) return setError("Enter the payer's reason.");
    onSubmit({
      type,
      receivedOn,
      source: source.trim(),
      payerClaimNumber: payerClaimNumber.trim() || undefined,
      reason: reason.trim() || undefined,
      reasonCode: reasonCode.trim() || undefined,
      groupCode: type === "DENIED" ? groupCode : undefined,
      deniedAmount: type === "DENIED" && deniedAmount ? Number(deniedAmount) : undefined,
      appealDueOn: type === "DENIED" && appealDueOn ? appealDueOn : undefined,
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record payer response"
      description="Enter what the payer reported (portal status, letter or EOB). Payments are recorded in Payments; they're what mark a claim paid."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button loading={pending} onClick={submit}>Record response</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Response
          <select className={`${fieldControlClass} mt-1.5`} value={type} onChange={(event) => setType(event.target.value as PayerResponseType)}>
            {types.map((option) => <option key={option} value={option}>{RESPONSE_LABEL[option]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink">
          Date received
          <input type="date" max={today} className={`${fieldControlClass} mt-1.5`} value={receivedOn} onChange={(event) => setReceivedOn(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold text-ink">
          Source
          <input className={`${fieldControlClass} mt-1.5`} maxLength={120} value={source} onChange={(event) => setSource(event.target.value)} placeholder="Payer portal, EOB dated…" />
        </label>
        <label className="block text-sm font-semibold text-ink sm:col-span-2">
          Payer claim number <span className="font-normal text-ink-muted">(optional)</span>
          <input className={`${fieldControlClass} mt-1.5`} maxLength={80} value={payerClaimNumber} onChange={(event) => setPayerClaimNumber(event.target.value)} />
        </label>
        {negative && (
          <>
            <label className="block text-sm font-semibold text-ink sm:col-span-2">
              Payer&apos;s reason
              <input className={`${fieldControlClass} mt-1.5`} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="As written on the EOB or rejection notice" />
            </label>
            <label className="block text-sm font-semibold text-ink">
              Reason code <span className="font-normal text-ink-muted">(CARC)</span>
              <input className={`${fieldControlClass} mt-1.5 font-mono`} maxLength={12} value={reasonCode} onChange={(event) => setReasonCode(event.target.value)} placeholder="e.g. 197" />
            </label>
          </>
        )}
        {type === "DENIED" && (
          <>
            <label className="block text-sm font-semibold text-ink">
              Group code
              <select className={`${fieldControlClass} mt-1.5`} value={groupCode} onChange={(event) => setGroupCode(event.target.value)}>
                <option value="CO">CO · Contractual</option>
                <option value="PR">PR · Patient responsibility</option>
                <option value="OA">OA · Other</option>
                <option value="PI">PI · Payer initiated</option>
                <option value="CR">CR · Correction</option>
              </select>
            </label>
            <label className="block text-sm font-semibold text-ink">
              Denied amount <span className="font-normal text-ink-muted">(blank = balance)</span>
              <input type="number" min={0} step={0.01} className={`${fieldControlClass} mt-1.5`} value={deniedAmount} onChange={(event) => setDeniedAmount(event.target.value)} />
            </label>
            <label className="block text-sm font-semibold text-ink">
              Appeal due by <span className="font-normal text-ink-muted">(optional)</span>
              <input type="date" min={today} className={`${fieldControlClass} mt-1.5`} value={appealDueOn} onChange={(event) => setAppealDueOn(event.target.value)} />
            </label>
          </>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function CloseDialog({ pending, onClose, onSubmit }: { pending: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Close this claim?"
      description="Closed claims leave the work lists and can't be reopened. Use it for duplicates, voided claims or balances you won't pursue."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Keep open</Button>
          <Button variant="danger" loading={pending} onClick={() => (reason.trim().length < 5 ? setError("Give a reason.") : onSubmit(reason.trim()))}>Close claim</Button>
        </>
      }
    >
      <label htmlFor="close-reason" className="mb-1.5 block text-sm font-semibold text-ink">Reason</label>
      <input id="close-reason" data-autofocus className={fieldControlClass} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </Dialog>
  );
}

function PaymentsCard({ claim }: { claim: Claim }) {
  if (!claim.payments.length) return null;
  return (
    <Card title="Payments applied">
      <ul className="divide-y divide-line">
        {claim.payments.map((payment) => (
          <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div>
              <Link href={`/dashboard/billing/payments/${payment.paymentId}`} className="font-semibold text-ink hover:text-brand-blue">
                {payment.source === "PAYER" ? payment.payerName : `Patient · ${payment.payerName}`} · {payment.reference}
              </Link>
              <p className="text-xs text-ink-muted">
                {formatDate(payment.paymentDate)} · paid {formatMoney(payment.amount)}
                {Number(payment.adjustment) > 0 ? ` · adj ${formatMoney(payment.adjustment)}${payment.adjustmentGroup ? ` (${payment.adjustmentGroup}${payment.adjustmentReason ? `-${payment.adjustmentReason}` : ""})` : ""}` : ""}
                {Number(payment.patientResponsibility) > 0 ? ` · patient ${formatMoney(payment.patientResponsibility)}` : ""}
              </p>
            </div>
            <StatusBadge tone={PAYMENT_STATUS[payment.status].tone}>{PAYMENT_STATUS[payment.status].label}</StatusBadge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DenialsCard({ claim }: { claim: Claim }) {
  if (!claim.denials.length) return null;
  return (
    <Card title="Denials" actions={<Link href="/dashboard/billing/denials" className="text-sm font-semibold text-brand-blue hover:text-teal">Work denials →</Link>}>
      <ul className="space-y-3">
        {claim.denials.map((denial) => (
          <li key={denial.id} className="text-sm">
            <p className="font-semibold text-ink">{denial.groupCode && denial.reasonCode ? `${denial.groupCode}-${denial.reasonCode} · ` : denial.reasonCode ? `${denial.reasonCode} · ` : ""}{denial.payerReason}</p>
            <p className="text-xs text-ink-muted">
              {formatDate(denial.createdAt)}{denial.deniedAmount ? ` · ${formatMoney(denial.deniedAmount)}` : ""}{denial.appealDueAt ? ` · appeal by ${formatDate(denial.appealDueAt, { utc: true })}` : ""}
            </p>
            <div className="mt-1"><StatusBadge tone={APPEAL_STATUS[denial.appealStatus].tone}>{APPEAL_STATUS[denial.appealStatus].label}</StatusBadge></div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function HistoryCard({ claim, timeZone }: { claim: Claim; timeZone: string }) {
  return (
    <Card title="History" description="Every status change and where it came from.">
      <ol className="space-y-3 border-l-2 border-line pl-4">
        {[...claim.events].reverse().map((event) => {
          const details = event.details as {
            reason?: string; source?: string; channel?: string; note?: string; errors?: number; file?: string;
            adjustments?: Array<{ group: string; reason: string; amount: number }>;
          };
          return (
            <li key={event.id} className="text-sm">
              <p className="text-ink">
                <span className="font-semibold">{CLAIM_STATUS[event.toStatus].label}</span>
                <span className="text-ink-muted"> · {CLAIM_EVENT_SOURCE[event.source] ?? event.source}{event.by ? ` (${event.by})` : ""}</span>
              </p>
              <p className="text-xs text-ink-muted">
                {formatDateTimeIn(event.createdAt, timeZone)}
                {event.externalReference ? ` · ref ${event.externalReference}` : ""}
                {details.channel ? ` · ${details.channel === "PAYER_PORTAL" ? "payer portal" : details.channel.toLowerCase()}` : ""}
                {details.source ? ` · ${details.source}` : ""}
                {details.reason ? ` · ${details.reason}` : ""}
                {details.note ? ` · ${details.note}` : ""}
                {details.file ? ` · ${details.file}` : ""}
                {details.adjustments?.length ? ` · ${details.adjustments.map((row) => `${row.group}-${row.reason} ${Number(row.amount).toFixed(2)}`).join(", ")}` : ""}
                {typeof details.errors === "number" && details.errors > 0 ? ` · ${details.errors} problem${details.errors === 1 ? "" : "s"}` : ""}
              </p>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
