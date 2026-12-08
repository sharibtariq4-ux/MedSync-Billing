// Shared by several portals › Doctors · route /dashboard/doctors
// Page: Every doctor in the hospital that's open now.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Lock, MessageCircle, Star } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Avatar from "@/app/components/ui/Avatar";
import EmptyState from "@/app/components/ui/EmptyState";
import Spinner from "@/app/components/ui/Spinner";
import TextField from "@/app/components/ui/TextField";
import { listDoctors, type DirectoryDoctor } from "@/app/lib/accounts-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { Localized, useT } from "@/app/lib/language";
import { formatMoney } from "@/app/lib/money";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

/** Every doctor in the hospital that's open now. Patients can see them all, but chat stays locked until their visit allows it. */
export default function DoctorsPage() {
  const t = useT();
  const { user } = useAuth();
  const [data, setData] = useState<Awaited<ReturnType<typeof listDoctors>> | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    let cancelled = false;
    listDoctors()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Doctors couldn't be loaded."));
    return () => {
      cancelled = true;
    };
  }, []);

  const doctors = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.doctors ?? []).filter((doctor) =>
      [doctor.name, doctor.specialty, doctor.memberCode, doctor.department].some((value) => value?.toLowerCase().includes(term)));
  }, [data, q]);

  return (
    <Localized>
      <PageHeader eyebrow={user.organization.name} title={t("Doctors")} description={t("Doctors at the hospital you have open. Switch hospital at the top to see others.")} />
      <TextField label={t("Search by name, speciality or ID")} value={q} maxLength={80} onChange={(event) => setQ(event.target.value)} className="mb-5 max-w-md" />
      {error && <Alert tone="error">{t(error)}</Alert>}
      {!data ? !error && <div className="flex justify-center py-12 text-brand-blue"><Spinner label={t("Doctors")} /></div>
        : !doctors.length ? <EmptyState title={t("No doctors found")} description={t("Try another search.")} />
          : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {doctors.map((doctor) => <DoctorCard key={doctor.id} doctor={doctor} hospital={data.hospital} canBook={Boolean(user.patientId)} />)}
            </ul>
          )}
    </Localized>
  );
}

function DoctorCard({ doctor, hospital, canBook }: { doctor: DirectoryDoctor; hospital: { name: string; currency: string }; canBook: boolean }) {
  const t = useT();
  const open = DAYS.filter((day) => doctor.weeklySchedule[day]?.length);
  return (
    <li className="flex flex-col rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-start gap-3">
        <Avatar name={doctor.name} src={doctor.avatarUrl} size={56} />
        <div className="min-w-0">
          <h2 className="font-semibold text-ink" dir="auto">{doctor.name}</h2>
          <p className="text-sm text-ink-muted">{doctor.specialty}{doctor.department ? ` · ${doctor.department}` : ""}</p>
          <p className="mt-0.5 text-xs text-ink-muted" dir="ltr">{[doctor.memberCode, hospital.name].filter(Boolean).join(" - ")}</p>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Detail label={t("Rating")}>
          {doctor.rating ? (
            <span className="inline-flex items-center gap-1"><Star className="size-4 fill-amber-400 text-amber-400" aria-hidden="true" /> {doctor.rating.average} ({doctor.rating.count})</span>
          ) : t("No ratings yet")}
        </Detail>
        <Detail label={t("Experience")}>{doctor.experienceYears === null ? t("Not given") : `${doctor.experienceYears} ${t("years")}`}</Detail>
        <Detail label={t("Fee")}>{Number(doctor.consultationFee) > 0 ? formatMoney(doctor.consultationFee) : t("No online fee")}</Detail>
        <Detail label={t("Qualification")}>{doctor.qualifications ?? t("Not given")}</Detail>
      </dl>
      <div className="mt-4 text-sm">
        <p className="font-semibold text-ink">{t("Timings")}</p>
        {!open.length ? <p className="text-ink-muted">{t("Not given")}</p> : (
          <ul className="mt-1 space-y-0.5 text-ink-muted">
            {open.map((day) => (
              <li key={day} className="flex justify-between gap-3">
                <span className="capitalize">{t(day)}</span>
                <span dir="ltr">{doctor.weeklySchedule[day]!.map((slot) => `${slot.start}-${slot.end}`).join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {doctor.chat && (
        <div className="mt-auto space-y-2 pt-5">
          {canBook && (
            <Link href={`/dashboard/appointments?book=${doctor.id}`} className="medsync-primary-action flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold text-white">
              {t("Book appointment")}
            </Link>
          )}
          {doctor.chat.appointmentId ? (
            <Link href={`/dashboard/chat?appointment=${doctor.chat.appointmentId}`} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold text-ink hover:bg-surface-muted">
              <MessageCircle className="size-4" aria-hidden="true" /> {t("Chat")}
            </Link>
          ) : (
            <p className="flex items-center gap-2 text-xs text-ink-muted"><Lock className="size-4 shrink-0" aria-hidden="true" /> {t(doctor.chat.lockedReason ?? "")}</p>
          )}
        </div>
      )}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{children}</dd>
    </div>
  );
}
