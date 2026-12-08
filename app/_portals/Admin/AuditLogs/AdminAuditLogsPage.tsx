// Admin portal › Audit Logs · route /dashboard/admin/audit-logs
// Page: The "Audit Logs" page. A read-only record of sign-ins, patient lookups and changes in the organization.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge, { type StatusTone } from "@/app/components/ui/StatusBadge";
import { fieldControlClass } from "@/app/components/ui/TextField";
import { listAuditEvents, listUsers, type AuditEvent, type OrgUser } from "@/app/lib/api-client";
import { ROLE_LABELS } from "@/app/lib/roles";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { formatDateTime, humanizeAction, personName } from "@/app/lib/labels";
import { zonedDayRange } from "@/app/lib/zoned-time";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";

function toneFor(action: string): StatusTone {
  if (/FAILED|LOCKED|REUSE|REVOKED|DEACTIVATED/.test(action)) return "danger";
  if (/PASSWORD|SESSION|AUTH_LOGOUT|LICENSE/.test(action)) return "warning";
  if (/SEARCH|LOGIN_SUCCEEDED/.test(action)) return "neutral";
  return "info";
}

function describeDetails(details: AuditEvent["details"]): string {
  if (!details) return "";
  return Object.entries(details)
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)}`)
    .join(" · ");
}

export default function AuditLogsPage() {
  const { user } = useAuth();
  const timeZone = user.organization.timezone;
  const [items, setItems] = useState<AuditEvent[] | null>(null);
  const [actions, setActions] = useState<string[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  // One person's history. "History" on User Management opens this page with ?user=<their id>.
  // Pages under AuthProvider only render in the browser (after the session check), so the address is readable here.
  const [person, setPerson] = useState<string>(() =>
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("user") ?? "",
  );
  const [people, setPeople] = useState<OrgUser[]>([]);

  useEffect(() => {
    listUsers().then(setPeople).catch(() => undefined);
  }, []);

  function choosePerson(id: string) {
    setPerson(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("user", id);
    else url.searchParams.delete("user");
    window.history.replaceState(null, "", url);
  }

  const range = {
    from: from ? zonedDayRange(from, timeZone).start.toISOString() : undefined,
    to: to ? zonedDayRange(to, timeZone).end.toISOString() : undefined,
  };

  useEffect(() => {
    let cancelled = false;
    listAuditEvents({ action, userId: person, ...range, limit: 50 })
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setCursor(result.nextCursor);
        setActions(result.actions);
        setError("");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "The audit log could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
    // range is derived from from/to/timeZone
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, person, from, to, timeZone]);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const result = await listAuditEvents({ action, userId: person ?? "", ...range, cursor, limit: 50 });
      setItems((current) => [...(current ?? []), ...result.items]);
      setCursor(result.nextCursor);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "More entries could not be loaded.");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <AdminSectionPage
      title="Audit Logs"
      description="A record of sign-ins, patient lookups and changes in your organization. MedSync offers no way to edit or delete entries."
    >
      <section className="rounded-2xl border border-line bg-surface shadow-(--medsync-shadow)">
        <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-end">
          <div className="md:w-72">
            <label htmlFor="audit-action" className="mb-1 block text-xs font-semibold text-ink-muted">Action</label>
            <select id="audit-action" className={`${fieldControlClass} py-2`} value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All actions</option>
              {actions.map((option) => <option key={option} value={option}>{humanizeAction(option)}</option>)}
            </select>
          </div>
          <div className="md:w-64">
            <label htmlFor="audit-person" className="mb-1 block text-xs font-semibold text-ink-muted">Person</label>
            <select id="audit-person" className={`${fieldControlClass} py-2`} value={person ?? ""} onChange={(e) => choosePerson(e.target.value)}>
              <option value="">Everyone</option>
              {people.map((option) => <option key={option.id} value={option.id}>{personName(option)} ({ROLE_LABELS[option.role]})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="audit-from" className="mb-1 block text-xs font-semibold text-ink-muted">From</label>
            <input id="audit-from" type="date" className={`${fieldControlClass} py-2`} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="audit-to" className="mb-1 block text-xs font-semibold text-ink-muted">To</label>
            <input id="audit-to" type="date" className={`${fieldControlClass} py-2`} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
          {(action || person || from || to) && (
            <Button size="sm" variant="ghost" onClick={() => { setAction(""); choosePerson(""); setFrom(""); setTo(""); }}>Clear filters</Button>
          )}
        </div>

        {error && <div className="p-4"><Alert tone="error">{error}</Alert></div>}
        {!items && !error && <p role="status" className="flex items-center gap-2 p-6 text-sm text-ink-muted"><Spinner size="sm" /> Loading audit log…</p>}

        {items && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-225 text-left text-sm">
              <thead className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-3">When</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  <th scope="col" className="px-4 py-3">Who</th>
                  <th scope="col" className="px-4 py-3">Record</th>
                  <th scope="col" className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((event) => (
                  <tr key={event.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{formatDateTime(event.createdAt)}</td>
                    <td className="px-4 py-3"><StatusBadge tone={toneFor(event.action)}>{humanizeAction(event.action)}</StatusBadge></td>
                    <td className="px-4 py-3">
                      {event.actor ? (
                        <>
                          <p className="font-medium text-ink">{personName(event.actor)}</p>
                          <p className="text-xs text-ink-muted">{event.actor.email}</p>
                        </>
                      ) : (
                        <span className="text-ink-muted">Unknown or signed-out user</span>
                      )}
                      {event.ipAddress && <p className="text-xs text-ink-muted">IP {event.ipAddress}</p>}
                    </td>
                    <td className="px-4 py-3 text-ink">
                      {event.entityType}
                      {event.entityId && <span className="block font-mono text-[11px] text-ink-muted">{event.entityId}</span>}
                    </td>
                    <td className="max-w-sm px-4 py-3 text-xs text-ink-muted">{describeDetails(event.details) || "—"}</td>
                  </tr>
                ))}
                {!items.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-ink-muted">No entries match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {cursor && (
          <div className="border-t border-line p-4 text-center">
            <Button variant="secondary" size="sm" loading={loadingMore} loadingLabel="Loading…" onClick={() => void loadMore()}>Load older entries</Button>
          </div>
        )}
      </section>
      <p className="mt-3 text-xs text-ink-muted">
        Details record field names and counts, never patient information. Retention and export controls arrive with data management settings.
      </p>
    </AdminSectionPage>
  );
}
