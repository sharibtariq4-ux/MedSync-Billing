// Biller portal › Claims › Detail
// Part of this tab: Extra claim cards: claim form and payers (coordination of benefits) and attachments.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Printer, Trash2 } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { getClaim, type Claim } from "@/app/lib/api-client";
import {
  createSecondaryClaim,
  deleteClaimAttachment,
  downloadClaimAttachment,
  getAttachmentTypes,
  saveBlob,
  SEQUENCE_LABEL,
  REFERRING_QUALIFIERS,
  setClaimPriorAuth,
  setClaimReferringProvider,
  uploadClaimAttachment,
} from "@/app/lib/billing-edi-client";
import { CLAIM_STATUS, formatDate, formatMoney } from "@/app/lib/labels";

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** Claim forms and coordination of benefits: print, next payer, prior auth. */
export function CoordinationCard({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const router = useRouter();
  const [authNumber, setAuthNumber] = useState(claim.priorAuthNumber ?? "");
  const [busy, setBusy] = useState<"" | "secondary" | "auth">("");
  const [error, setError] = useState("");

  async function secondary() {
    setBusy("secondary");
    setError("");
    try {
      const created = await createSecondaryClaim(claim.id);
      router.push(`/dashboard/billing/claims/${created.id}`);
    } catch (createError) {
      setError(message(createError, "The claim to the next payer could not be created."));
      setBusy("");
    }
  }

  async function saveAuth() {
    setBusy("auth");
    setError("");
    try {
      onChange(await setClaimPriorAuth(claim.id, authNumber.trim() || null));
    } catch (saveError) {
      setError(message(saveError, "The authorization number could not be saved."));
    } finally {
      setBusy("");
    }
  }

  return (
    <Card title="Claim form & payers">
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={claim.payerSequence === "PRIMARY" ? "info" : "pending"}>{SEQUENCE_LABEL[claim.payerSequence]} payer</StatusBadge>
          <Link href={`/dashboard/billing/claims/${claim.id}/cms1500`}>
            <Button size="sm" variant="secondary" icon={<Printer className="size-4" aria-hidden="true" />}>CMS-1500</Button>
          </Link>
        </div>

        {claim.primaryClaim && (
          <p className="text-ink-muted">
            Bills what{" "}
            <Link href={`/dashboard/billing/claims/${claim.primaryClaim.id}`} className="font-semibold text-brand-blue">{claim.primaryClaim.claimNumber}</Link>{" "}
            ({claim.primaryClaim.payerName}) left: earlier payers paid {formatMoney(claim.priorPayerPaid)}.
          </p>
        )}
        {claim.followingClaims.length > 0 && (
          <ul className="space-y-1">
            {claim.followingClaims.map((following) => (
              <li key={following.id} className="flex items-center justify-between gap-2">
                <Link href={`/dashboard/billing/claims/${following.id}`} className="font-mono font-semibold text-brand-blue">{following.claimNumber}</Link>
                <span className="text-xs text-ink-muted">{SEQUENCE_LABEL[following.payerSequence]} · {following.payerName} · {CLAIM_STATUS[following.status].label}</span>
              </li>
            ))}
          </ul>
        )}
        {Number(claim.transferredToSecondary) > 0 && (
          <p className="text-xs text-ink-muted">{formatMoney(claim.transferredToSecondary)} of the patient&apos;s share is billed to the next payer.</p>
        )}
        {claim.can.createSecondary && (
          <div className="rounded-xl bg-surface-muted p-3">
            <p className="text-ink">The patient still owes {formatMoney(claim.financials.patientBalance)}. If they have other insurance, bill it next.</p>
            <Button className="mt-2" size="sm" onClick={secondary} loading={busy === "secondary"} loadingLabel="Creating…">
              Bill {claim.payerSequence === "PRIMARY" ? "secondary" : "tertiary"} insurance
            </Button>
          </div>
        )}

        <ReferringProvider claim={claim} onChange={onChange} />

        <div>
          <label htmlFor="prior-auth" className="mb-1 block font-semibold text-ink">Prior authorization number</label>
          {claim.can.editPriorAuth ? (
            <div className="flex gap-2">
              <input id="prior-auth" className={fieldControlClass} value={authNumber} maxLength={50} onChange={(event) => setAuthNumber(event.target.value)} placeholder="None" />
              <Button size="sm" variant="secondary" onClick={saveAuth} loading={busy === "auth"} disabled={authNumber.trim() === (claim.priorAuthNumber ?? "")}>Save</Button>
            </div>
          ) : (
            <p className="text-ink">{claim.priorAuthNumber ?? "None"}</p>
          )}
          <p className="mt-1 text-xs text-ink-muted">
            Filled in automatically from an approved <Link href="/dashboard/billing/prior-auths" className="font-semibold text-brand-blue">prior authorization</Link> that covers this visit.
          </p>
        </div>
      </div>
    </Card>
  );
}

/** Box 17: who referred, ordered or supervised the service. */
function ReferringProvider({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const current = claim.referringProvider;
  const [name, setName] = useState(current?.name ?? "");
  const [npi, setNpi] = useState(current?.npi ?? "");
  const [qualifier, setQualifier] = useState(current?.qualifier ?? "DN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editable = claim.can.editPriorAuth;
  const dirty = name.trim() !== (current?.name ?? "") || npi !== (current?.npi ?? "") || qualifier !== (current?.qualifier ?? "DN");

  async function save(clear = false) {
    setBusy(true);
    setError("");
    try {
      const updated = await setClaimReferringProvider(claim.id, clear ? { name: "" } : { name: name.trim(), npi, qualifier });
      onChange(updated);
      if (clear) {
        setName("");
        setNpi("");
        setQualifier("DN");
      }
    } catch (saveError) {
      setError(message(saveError, "The referring provider could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  if (!editable) {
    return (
      <div>
        <p className="mb-1 font-semibold text-ink">Referring provider (box 17)</p>
        <p className="text-ink">{current ? `${current.name} · NPI ${current.npi} · ${REFERRING_QUALIFIERS[current.qualifier] ?? current.qualifier}` : "None"}</p>
      </div>
    );
  }
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 font-semibold text-ink">Referring provider (box 17)</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <input aria-label="Referring provider name" className={fieldControlClass} maxLength={120} placeholder="Dr. Alex Rivera" value={name} onChange={(event) => setName(event.target.value)} />
        <input aria-label="Referring provider NPI" className={`${fieldControlClass} font-mono`} inputMode="numeric" maxLength={10} placeholder="NPI" value={npi} onChange={(event) => setNpi(event.target.value.replace(/\D/g, ""))} />
        <select aria-label="Role" className={fieldControlClass} value={qualifier} onChange={(event) => setQualifier(event.target.value)}>
          {Object.entries(REFERRING_QUALIFIERS).map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
        </select>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" loading={busy} disabled={!dirty || !name.trim()} onClick={() => void save()}>Save</Button>
          {current && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(true)}>Remove</Button>}
        </div>
      </div>
      <p className="text-xs text-ink-muted">Needed for specialist, therapy, imaging and lab claims. Find NPIs on the NPPES registry.</p>
      {error && <Alert tone="error">{error}</Alert>}
    </fieldset>
  );
}

/** Supporting documents sent with the claim (PWK in the 837P). */
export function AttachmentsCard({ claim, onChange }: { claim: Claim; onChange: (claim: Claim) => void }) {
  const [types, setTypes] = useState<Array<{ code: string; label: string }>>([]);
  const [reportType, setReportType] = useState("OZ");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    getAttachmentTypes()
      .then((result) => !cancelled && setTypes(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const label = (code: string) => types.find((type) => type.code === code)?.label ?? code;

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await uploadClaimAttachment(claim.id, file, reportType, description.trim() || undefined);
      setDescription("");
      onChange(await getClaim(claim.id));
    } catch (uploadError) {
      setError(message(uploadError, "The file could not be attached."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(attachmentId: string) {
    setError("");
    try {
      await deleteClaimAttachment(claim.id, attachmentId);
      onChange(await getClaim(claim.id));
    } catch (removeError) {
      setError(message(removeError, "The attachment could not be removed."));
    }
  }

  async function open(attachmentId: string, fileName: string) {
    try {
      const file = await downloadClaimAttachment(claim.id, attachmentId);
      saveBlob(file.blob, fileName);
    } catch (openError) {
      setError(message(openError, "The attachment could not be opened."));
    }
  }

  return (
    <Card title="Attachments" description="Records the payer needs with the claim. They're referenced in the 837P (PWK); send the documents to your clearinghouse with the claim number.">
      <div className="space-y-3 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        {!claim.attachments.length ? (
          <p className="text-ink-muted">No attachments.</p>
        ) : (
          <ul className="divide-y divide-line">
            {claim.attachments.map((attachment) => (
              <li key={attachment.id} className="flex items-center justify-between gap-2 py-2">
                <button type="button" onClick={() => open(attachment.id, attachment.fileName)} className="flex min-w-0 items-center gap-2 text-left">
                  <FileText className="size-4 shrink-0 text-teal" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink hover:text-brand-blue">{attachment.fileName}</span>
                    <span className="block text-xs text-ink-muted">
                      {label(attachment.reportType)} · {Math.ceil(attachment.sizeBytes / 1024)} KB · {formatDate(attachment.createdAt)}
                      {attachment.description ? ` · ${attachment.description}` : ""}
                    </span>
                  </span>
                </button>
                {claim.can.attach && (
                  <Button size="sm" variant="ghost" aria-label={`Remove ${attachment.fileName}`} onClick={() => remove(attachment.id)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {claim.can.attach && (
          <div className="space-y-2 rounded-xl bg-surface-muted p-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink">Document type</span>
              <select className={fieldControlClass} value={reportType} onChange={(event) => setReportType(event.target.value)}>
                {(types.length ? types : [{ code: "OZ", label: "Support data for claim" }]).map((type) => (
                  <option key={type.code} value={type.code}>{type.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink">Description (optional)</span>
              <input className={fieldControlClass} value={description} maxLength={300} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/tiff" className="sr-only" aria-label="Choose a file to attach" onChange={(event) => upload(event.target.files?.[0])} />
            <Button size="sm" variant="secondary" onClick={() => input.current?.click()} loading={busy} loadingLabel="Uploading…" icon={<Paperclip className="size-4" aria-hidden="true" />}>
              Attach PDF or image
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
