// Patient portal › Saved Card And Autopay · route /dashboard/patient/autopay
// Page: The patient's saved card, and what it pays automatically.
"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CreditCard } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getAutopay, removeSavedCard, setAutopay, startSavingCard, type Autopay, type AutopayTarget } from "@/app/lib/health-client";
import { formatDate, formatMoney } from "@/app/lib/labels";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const EVERY = { WEEKLY: "every week", BIWEEKLY: "every two weeks", MONTHLY: "every month" };

type Item = { target: AutopayTarget; id: string; title: string; detail: string; autopay: boolean; terms: string };

function itemsOf(data: Autopay): Item[] {
  return [
    ...data.plans.map((plan): Item => ({
      target: "PLAN",
      id: plan.id,
      title: "Payment plan",
      detail: `${formatMoney(plan.installmentAmount)} ${EVERY[plan.frequency]} · ${formatMoney(plan.remaining)} left${plan.nextDue ? ` · next due ${formatDate(plan.nextDue.date, { utc: true })}` : ""}`,
      autopay: plan.autopay,
      terms: `up to ${formatMoney(plan.installmentAmount)} ${EVERY[plan.frequency]}, for plan payments that fall due after today, until the plan is paid off. It's never more than you still owe.`,
    })),
    ...data.memberships.map((membership): Item => ({
      target: "MEMBERSHIP",
      id: membership.id,
      title: `${membership.name} membership`,
      detail: `${formatMoney(membership.price)} plus any tax${membership.nextDueAt ? ` · next due ${formatDate(membership.nextDueAt)}` : ""}`,
      autopay: membership.autopay,
      terms: `your membership dues each time they're due after today (currently ${formatMoney(membership.price)} plus any tax), until your membership ends. The practice can change its price.`,
    })),
  ];
}

/** The patient's saved card, and what it pays automatically. */
export default function AutopayPage() {
  const [data, setData] = useState<Autopay | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState<Item | "REMOVE" | null>(null);
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAutopay()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Your saved card couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  function close() {
    setConfirming(null);
    setAgreed(false);
  }

  async function run(name: string, work: () => Promise<Autopay | void>) {
    setBusy(name);
    setError("");
    try {
      const result = await work();
      if (result) setData(result);
      close();
    } catch (runError) {
      close();
      setError(runError instanceof Error ? runError.message : "That couldn't be saved.");
    } finally {
      setBusy("");
    }
  }

  const saveCard = () => run("card", async () => {
    const { url } = await startSavingCard();
    window.location.assign(url);
  });
  const cardName = data?.card ? `${data.card.brand ? data.card.brand.charAt(0).toUpperCase() + data.card.brand.slice(1) : "Card"} ending in ${data.card.last4 ?? "****"}` : "";
  const items = data ? itemsOf(data) : [];

  return (
    <>
      <PageHeader eyebrow="Billing" title="Saved card & autopay" description="Save a card, then choose which payments it makes automatically." />
      <Suspense fallback={null}><ReturnNotice /></Suspense>
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {!data ? !error && <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading your saved card" /></div> : (
        <div className="space-y-6">
          {!data.available && <Alert tone="info">Autopay isn&apos;t available at this practice right now, so nothing is being charged automatically. Contact them for other ways to pay.</Alert>}
          <Card title="Your card" description="Our payment processor, Stripe, keeps your card number. MedSync never sees it.">
            {data.card ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex items-center gap-3 text-sm font-semibold text-ink">
                  <CreditCard className="size-5" aria-hidden="true" />
                  <span>
                    {cardName}
                    {data.card.expMonth && data.card.expYear && <span className="block text-xs font-normal text-ink-muted">Expires {String(data.card.expMonth).padStart(2, "0")}/{data.card.expYear}</span>}
                  </span>
                </p>
                <div className="flex gap-2">
                  {data.available && <Button size="sm" variant="secondary" loading={busy === "card"} onClick={() => void saveCard()}>Replace</Button>}
                  <Button size="sm" variant="ghost" disabled={busy !== ""} onClick={() => setConfirming("REMOVE")}>Remove</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-sm text-ink-muted">
                <p>You don&apos;t have a saved card. Saving one doesn&apos;t charge it or turn on autopay.</p>
                {data.available && <Button loading={busy === "card"} loadingLabel="Opening secure page…" onClick={() => void saveCard()}>Save a card</Button>}
              </div>
            )}
          </Card>
          <Card title="Autopay">
            {!items.length ? <p className="text-sm text-ink-muted">You don&apos;t have a payment plan or membership to set up.</p> : (
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className="font-semibold text-ink">{item.title}</p>
                      <p className="text-ink-muted">{item.detail}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge tone={item.autopay ? "success" : "neutral"}>{item.autopay ? "Autopay on" : "Autopay off"}</StatusBadge>
                      {item.autopay ? (
                        <Button size="sm" variant="secondary" loading={busy === item.id} onClick={() => void run(item.id, () => setAutopay({ target: item.target, id: item.id, enabled: false }))}>Turn off</Button>
                      ) : (
                        <Button size="sm" disabled={!data.card || !data.available || busy !== ""} onClick={() => setConfirming(item)}>Turn on</Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      {confirming === "REMOVE" && (
        <Dialog
          open
          size="sm"
          title="Remove your saved card?"
          description="This also turns off all your autopay. Anything you owe will still be due."
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>Keep card</Button>
              <Button variant="danger" loading={busy === "remove"} onClick={() => void run("remove", removeSavedCard)}>Remove card</Button>
            </>
          }
        >
          <p className="text-sm text-ink-muted">A payment that&apos;s already being processed can still go through.</p>
        </Dialog>
      )}
      {confirming && confirming !== "REMOVE" && (
        <Dialog
          open
          title={`Turn on autopay: ${confirming.title}`}
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button
                loading={busy === confirming.id}
                disabled={!agreed}
                onClick={() => void run(confirming.id, () => setAutopay({ target: confirming.target, id: confirming.id, enabled: true }))}
              >
                Turn on autopay
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-sm text-ink">
            <p>MedSync will charge your {cardName} {confirming.terms}</p>
            <ul className="list-disc space-y-1 pl-5 text-ink-muted">
              {confirming.target === "PLAN" && <li>We&apos;ll remind you in MedSync up to three days before each payment.</li>}
              <li>If a payment doesn&apos;t go through, we may try up to two more times, at least three days apart.</li>
              <li>You can turn this off here at any time before a payment is made.</li>
              <li>If you replace your saved card, autopay uses the new one.</li>
            </ul>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              <span>I authorize these automatic payments.</span>
            </label>
          </div>
        </Dialog>
      )}
    </>
  );
}

function ReturnNotice() {
  const result = useSearchParams().get("card");
  if (result !== "saved" && result !== "cancelled") return null;
  return (
    <div className="mb-6">
      {result === "saved"
        ? <Alert tone="success" title="Your card is being saved">If it isn&apos;t shown yet, refresh this page in a minute. Autopay stays off until you turn it on.</Alert>
        : <Alert tone="info">No new card was saved, and nothing was charged.</Alert>}
    </div>
  );
}
