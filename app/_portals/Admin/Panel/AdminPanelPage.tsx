// Admin portal › Panel · route /dashboard/admin/panel
// Page: The "Admin Panel" page. Tabs for sign-up approvals, staff IDs, patients, doctors, receptionists, billers, appointments, chat access, chats and packages; the Super Admin also sees administrators and purchases.
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ClipboardCheck, ConciergeBell, IdCard, KeyRound, MessagesSquare, Package, Receipt, ShieldCheck, ShoppingCart, Stethoscope, Users, type LucideIcon } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import { getPanelHospitals, getPanelSummary, type PanelHospital } from "@/app/lib/accounts-client";
import { Localized, useT } from "@/app/lib/language";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";
import { AccessControlTab, AppointmentsTab, ChatsTab } from "@/app/_portals/Admin/Panel/ActivityTabs";
import ApprovalsList from "@/app/_portals/Shared/components/ApprovalsList";
import IdsTab from "@/app/_portals/Admin/Panel/IdsTab";
import PackagesTab from "@/app/_portals/Admin/Panel/PackagesTab";
import PeopleTab from "@/app/_portals/Admin/Panel/PeopleTab";
import { AdminsTab, PurchasesTab } from "@/app/_portals/Admin/Panel/SuperAdminTabs";
import { errorText, Loading, SearchBar, type PanelContext } from "@/app/_portals/Admin/Panel/shared";

const TABS = [
  { key: "approvals", label: "Pending approvals", icon: ClipboardCheck },
  { key: "patients", label: "Patients", icon: Users },
  { key: "doctors", label: "Doctors", icon: Stethoscope },
  { key: "receptionists", label: "Receptionists", icon: ConciergeBell },
  { key: "billers", label: "Billers", icon: Receipt },
  { key: "ids", label: "Staff IDs", icon: IdCard },
  { key: "appointments", label: "Appointments", icon: CalendarDays },
  { key: "access", label: "Access Control", icon: KeyRound },
  { key: "chats", label: "Chat Management", icon: MessagesSquare },
  { key: "packages", label: "Packages / Subscriptions", icon: Package },
  // Only the Super Admin sees these two.
  { key: "admins", label: "Admins", icon: ShieldCheck, owner: true },
  { key: "purchases", label: "Purchases", icon: ShoppingCart, owner: true },
] as const satisfies ReadonlyArray<{ key: string; label: string; icon: LucideIcon; owner?: boolean }>;
const ownerOnly = (item: (typeof TABS)[number]) => "owner" in item && item.owner;
type TabKey = (typeof TABS)[number]["key"];

export default function AdminPanelPage() {
  return (
    <Suspense fallback={<Loading error="" />}>
      <Localized><AdminPanel /></Localized>
    </Suspense>
  );
}

function AdminPanel() {
  const t = useT();
  const router = useRouter();
  const requested = useSearchParams().get("tab");
  const asked: TabKey = TABS.find((item) => item.key === requested)?.key ?? "approvals";
  const [data, setData] = useState<{ isSuperAdmin: boolean; hospitals: PanelHospital[] } | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [hospitalId, setHospitalId] = useState("");
  const [waiting, setWaiting] = useState<number | null>(null);

  const reloadHospitals = useCallback(async () => {
    try {
      setData(await getPanelHospitals());
      setError("");
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getPanelHospitals()
      .then((result) => !cancelled && setData(result))
      .catch((loadError: unknown) => !cancelled && setError(errorText(loadError)));
    return () => {
      cancelled = true;
    };
  }, []);

  // The red number on "Pending approvals", whichever tab is open.
  useEffect(() => {
    let cancelled = false;
    getPanelSummary(hospitalId || undefined)
      .then((summary) => !cancelled && setWaiting(summary.pending.total))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hospitalId]);

  // Searches after a short pause in typing, not after every letter.
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const tabs = TABS.filter((item) => data?.isSuperAdmin || !ownerOnly(item));
  // A hospital administrator who opens a Super Admin link sees the first tab instead.
  const tab: TabKey = tabs.some((item) => item.key === asked) ? asked : "approvals";

  const context = useMemo<PanelContext | null>(
    () => data && { ...data, query: { q: q || undefined, organizationId: hospitalId || undefined }, reloadHospitals },
    [data, q, hospitalId, reloadHospitals],
  );

  function open(next: TabKey) {
    setSearch("");
    setQ("");
    router.replace(`/dashboard/admin/panel?tab=${next}`, { scroll: false });
    // Bring the tab buttons and the new tab's content into view, wherever the page was scrolled.
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <PageHeader
        eyebrow={t(data?.isSuperAdmin ? "Super Admin" : "Admin")}
        title={t("Admin Panel")}
        description={t(data?.isSuperAdmin ? "You can manage every hospital, doctor and billing agency." : "You can manage your own hospital.")}
      />
      <nav aria-label={t("Admin Panel")} className="mb-5 grid grid-cols-2 gap-2 md:grid-cols-5">
        {tabs.map((item, index) => {
          const current = item.key === tab;
          return (
            <button key={item.key} type="button" aria-current={current ? "page" : undefined} onClick={() => open(item.key)}
              className={`flex min-h-16 items-center gap-3 rounded-2xl border px-4 py-3 text-start text-sm font-bold sm:text-base ${current ? "border-brand-blue bg-brand-blue text-white" : "border-line bg-surface text-ink hover:border-brand-blue/50"}`}>
              <item.icon className="size-5 shrink-0" aria-hidden="true" />
              <span>{index + 1}. {t(item.label)}</span>
              {item.key === "approvals" && waiting !== null && waiting > 0 && (
                <span className={`ms-auto rounded-full px-2 py-0.5 text-xs font-bold ${current ? "bg-white text-brand-blue" : "bg-red-600 text-white"}`} aria-label={`${waiting} ${t("waiting")}`}>{waiting}</span>
              )}
            </button>
          );
        })}
      </nav>
      {error && data && <div className="mb-4"><Alert tone="error">{t(error)}</Alert></div>}
      {!context ? <Loading error={error} /> : (
        <>
          <div className="mb-5">
            <SearchBar value={search} onChange={setSearch} hospitals={context.hospitals} hospitalId={hospitalId} onHospital={setHospitalId} showHospitals={context.isSuperAdmin} />
          </div>
          {tab === "approvals" && <ApprovalsList reach="panel" organizationId={hospitalId || undefined} search={q} onCountChange={setWaiting} />}
          {tab === "ids" && <IdsTab context={context} />}
          {tab === "patients" && <PeopleTab key={tab} role="PATIENT" context={context} />}
          {tab === "doctors" && <PeopleTab key={tab} role="DOCTOR" context={context} />}
          {tab === "receptionists" && <PeopleTab key={tab} role="RECEPTIONIST" context={context} />}
          {tab === "billers" && <PeopleTab key={tab} role="BILLING_SPECIALIST" context={context} />}
          {tab === "appointments" && <AppointmentsTab context={context} />}
          {tab === "access" && <AccessControlTab context={context} />}
          {tab === "chats" && <ChatsTab context={context} />}
          {tab === "packages" && <PackagesTab context={context} />}
          {tab === "admins" && context.isSuperAdmin && <AdminsTab context={context} />}
          {tab === "purchases" && context.isSuperAdmin && <PurchasesTab context={context} />}
        </>
      )}
    </>
  );
}
