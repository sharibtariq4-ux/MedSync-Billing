// Shared by several portals › shared parts
// Part of this tab: The rupee and dollar rate used to show both currencies.
"use client";

import { useState, type SubmitEvent } from "react";
import { RefreshCw } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import TextField from "@/app/components/ui/TextField";
import { refreshExchangeRate, setExchangeRate, type ExchangeRate } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";

const AUTOMATIC_RATE = "ExchangeRate-API";

/** The rupee and dollar rate used to show both currencies. It never changes what a patient is charged. */
export default function ExchangeRateCard() {
  const t = useT();
  const { user, reload } = useAuth();
  const { currency, pkrPerUsd, pkrRateAt, pkrRateSource } = user.organization;
  const [value, setValue] = useState(pkrPerUsd ? String(Number(pkrPerUsd)) : "");
  const [busy, setBusy] = useState<"save" | "today" | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function run(kind: "save" | "today", action: () => Promise<ExchangeRate>) {
    setBusy(kind);
    setMessage(null);
    try {
      const saved = await action();
      setValue(saved.pkrPerUsd ? String(Number(saved.pkrPerUsd)) : "");
      await reload();
      setMessage({ tone: "success", text: saved.pkrPerUsd ? "Exchange rate saved. Amounts now show in both currencies." : "Exchange rate removed. Only your own currency is shown now." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "The rate couldn't be saved." });
    } finally {
      setBusy(null);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = value.trim();
    if (text && (!/^\d{1,5}(\.\d{1,4})?$/.test(text) || Number(text) < 10 || Number(text) > 10_000)) {
      setMessage({ tone: "error", text: "Enter how many rupees one US dollar is worth, from 10 to 10,000." });
      return;
    }
    void run("save", () => setExchangeRate(text ? Number(text) : null));
  }

  return (
    <Localized>
      <Card title={t("PKR and USD exchange rate")} description={t("Used to show every amount in both currencies. Patients are always charged in your hospital's own currency.")}>
        <form noValidate onSubmit={submit} className="space-y-4">
          <p className="text-sm text-ink">{t("Your currency")}: <strong dir="ltr">{currency}</strong></p>
          <div className="flex flex-wrap items-end gap-3">
            <TextField label={t("1 US dollar in rupees (PKR)")} dir="ltr" inputMode="decimal" maxLength={10} value={value} onChange={(event) => setValue(event.target.value)} className="w-full sm:w-64" />
            <Button type="submit" loading={busy === "save"} disabled={busy !== null}>{t("Save rate")}</Button>
            <Button variant="secondary" icon={<RefreshCw className="size-4" aria-hidden="true" />} loading={busy === "today"} disabled={busy !== null} onClick={() => void run("today", refreshExchangeRate)}>{t("Use today's rate")}</Button>
          </div>
          {message && <Alert tone={message.tone}>{t(message.text)}</Alert>}
          <p className="text-xs leading-5 text-ink-muted">
            {pkrRateAt && <>{t("Rate from")} <span dir="ltr">{formatDate(pkrRateAt)}</span>. </>}
            {t("It updates itself every day. A rate you type stays until you change it. Leave it blank and save to show only one currency.")}{" "}
            {pkrRateSource === AUTOMATIC_RATE && (
              <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-blue hover:text-teal">Rates By Exchange Rate API</a>
            )}
          </p>
        </form>
      </Card>
    </Localized>
  );
}
