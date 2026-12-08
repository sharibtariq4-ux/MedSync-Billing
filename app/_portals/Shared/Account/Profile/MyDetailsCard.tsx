// Shared by several portals › Account › Profile
// Part of this tab: The person's ID and the details they gave at sign-up.
"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import Link from "next/link";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import PhoneField, { phoneError } from "@/app/components/ui/PhoneField";
import Spinner from "@/app/components/ui/Spinner";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import { GENDERS, getMyDetails, updateMyDetails, type MyDetails } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDate } from "@/app/lib/labels";
import { Localized, useT } from "@/app/lib/language";
import { formatMoney } from "@/app/lib/money";

const toForm = (details: MyDetails) => ({
  fatherName: details.fatherName ?? "",
  age: details.age?.toString() ?? "",
  gender: details.gender ?? "",
  address: details.address ?? "",
  emergencyPhone: details.emergencyPhone ?? "",
  nationalId: "",
});

/** The person's ID and the details they gave at sign-up. */
export default function MyDetailsCard() {
  const t = useT();
  const { user } = useAuth();
  const [details, setDetails] = useState<MyDetails | null>(null);
  const [form, setForm] = useState<ReturnType<typeof toForm> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const isPatient = user.role === "PATIENT";

  useEffect(() => {
    let cancelled = false;
    getMyDetails()
      .then((result) => {
        if (cancelled) return;
        setDetails(result);
        setForm(toForm(result));
      })
      .catch((error: unknown) => !cancelled && setMessage({ tone: "error", text: error instanceof Error ? error.message : "Your details couldn't be loaded." }));
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || !details) return;
    const before = toForm(details);
    const phoneProblem = form.emergencyPhone !== before.emergencyPhone ? phoneError(form.emergencyPhone, { required: isPatient }) : undefined;
    if (phoneProblem) return setMessage({ tone: "error", text: phoneProblem });
    if (form.age && (!/^\d{1,3}$/.test(form.age) || Number(form.age) > 130)) return setMessage({ tone: "error", text: "Enter your age in years." });
    setBusy(true);
    setMessage(null);
    try {
      // Sends only what changed.
      const saved = await updateMyDetails({
        ...(form.fatherName !== before.fatherName ? { fatherName: form.fatherName.trim() } : {}),
        ...(form.age && form.age !== before.age ? { age: Number(form.age) } : {}),
        ...(form.gender && form.gender !== before.gender ? { gender: form.gender } : {}),
        ...(form.address !== before.address ? { address: form.address.trim() } : {}),
        ...(form.emergencyPhone !== before.emergencyPhone ? { emergencyPhone: form.emergencyPhone } : {}),
        ...(form.nationalId.trim() ? { nationalId: form.nationalId.trim() } : {}),
      });
      setDetails(saved);
      setForm(toForm(saved));
      setMessage({ tone: "success", text: "Saved." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Your details couldn't be saved." });
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof ReturnType<typeof toForm>, value: string) => setForm((current) => current && { ...current, [key]: value });

  return (
    <Localized>
      <Card title={t("My ID and details")}>
        {message && <div className="mb-4"><Alert tone={message.tone}>{t(message.text)}</Alert></div>}
        {!details || !form ? !message && <div className="text-brand-blue"><Spinner label={t("Loading")} /></div> : (
          <form noValidate onSubmit={submit} className="space-y-5">
            <dl className="grid gap-4 rounded-2xl bg-surface-muted p-4 sm:grid-cols-2">
              <Fact label="ID"><span className="font-mono text-lg" dir="ltr">{details.memberCode ?? "—"}</span></Fact>
              <Fact label="Hospital">{details.hospital.name}{details.hospital.joinCode && <span className="block font-mono text-xs font-normal" dir="ltr">{details.hospital.joinCode}</span>}</Fact>
              {details.department && <Fact label="Department">{details.department.name}</Fact>}
              {details.shift && <Fact label="Shift timing">{t(details.shift)}</Fact>}
              {details.nationalIdMasked && <Fact label="CNIC / ID card number"><span dir="ltr">{details.nationalIdMasked}</span></Fact>}
              {details.doctor && (
                <>
                  <Fact label="Speciality">{details.doctor.specialty}</Fact>
                  {details.doctor.experienceYears !== null && <Fact label="Experience">{details.doctor.experienceYears} {t("years")}</Fact>}
                  {details.doctor.consultationFee && <Fact label="Consultation fee">{formatMoney(details.doctor.consultationFee)}</Fact>}
                </>
              )}
            </dl>
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label={t("Father's name")} maxLength={120} value={form.fatherName} onChange={(event) => set("fatherName", event.target.value)} />
              <TextField label={t("Age")} inputMode="numeric" maxLength={3} value={form.age} onChange={(event) => set("age", event.target.value)} hint={details.ageRecordedAt ? `${t("Last updated")}: ${formatDate(details.ageRecordedAt)}` : undefined} />
              <label className="block text-sm font-semibold text-ink">{t("Gender")}
                <select className={`${fieldControlClass} mt-1.5`} value={form.gender} onChange={(event) => set("gender", event.target.value)}>
                  <option value="">{t("Choose")}</option>
                  {/* Keeps an answer staff recorded that isn't in this list. */}
                  {(form.gender && !GENDERS.includes(form.gender) ? [form.gender, ...GENDERS] : GENDERS).map((row) => <option key={row} value={row}>{t(row)}</option>)}
                </select>
              </label>
              <PhoneField label={t("Emergency contact number")} required={isPatient} value={form.emergencyPhone} onChange={(value) => set("emergencyPhone", value)} autoComplete="off" />
              <TextField label={t("Address")} maxLength={200} value={form.address} onChange={(event) => set("address", event.target.value)} />
              <TextField label={t("New CNIC / ID card number")} dir="ltr" maxLength={30} autoComplete="off" value={form.nationalId} onChange={(event) => set("nationalId", event.target.value)} hint={t("Leave blank to keep the saved one.")} />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" loading={busy}>{t("Save")}</Button>
              {isPatient && (
                <>
                  <Link href="/dashboard/patient/documents" className="text-sm font-semibold text-brand-blue">{t("Medical history and reports")}</Link>
                  <Link href="/dashboard/appointments" className="text-sm font-semibold text-brand-blue">{t("Appointment history")}</Link>
                </>
              )}
            </div>
          </form>
        )}
      </Card>
    </Localized>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div>
      <dt className="text-xs text-ink-muted">{t(label)}</dt>
      <dd className="font-semibold text-ink" dir="auto">{children}</dd>
    </div>
  );
}
