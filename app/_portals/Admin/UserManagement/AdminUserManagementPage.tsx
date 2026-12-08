// Admin portal › User Management · route /dashboard/admin/users
// Page: The "User Management" page. Invite staff, assign roles, approve access requests and control access.
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, UserPlus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Avatar from "@/app/components/ui/Avatar";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass, inlineFieldClass } from "@/app/components/ui/TextField";
import {
  createInvitation,
  apiRequest,
  listInvitations,
  listProviders,
  listUsers,
  revokeInvitation,
  updateUser,
  type Invitation,
  type OrgUser,
  type Provider,
} from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { copyText } from "@/app/lib/clipboard";
import { formatDate, formatDateTime, personName } from "@/app/lib/labels";
import { ROLE_LABELS, type ApiRole } from "@/app/lib/roles";
import AdminSectionPage from "@/app/_portals/Admin/components/AdminSectionPage";
import StarterKeysCard from "@/app/_portals/Admin/UserManagement/StarterKeysCard";

const STAFF_ROLES: ApiRole[] = ["ADMIN", "DOCTOR", "RECEPTIONIST", "BILLING_SPECIALIST"];
/** Each account has one administrator, and only the Super Admin chooses who (the API checks it too). */
const rolesFor = (isSuperAdmin: boolean) => (isSuperAdmin ? STAFF_ROLES : STAFF_ROLES.filter((role) => role !== "ADMIN"));

export default function UsersPage() {
  const { user: me } = useAuth();
  const roles = rolesFor(me.isSuperAdmin);
  const [users, setUsers] = useState<OrgUser[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"users" | "invitations">("users");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<ApiRole | "">("");
  const [statusFilter, setStatusFilter] = useState<"" | "ACTIVE" | "INACTIVE" | "PENDING_APPROVAL">("");
  const [inviting, setInviting] = useState(false);
  const [issuedLink, setIssuedLink] = useState<{ email: string; url: string; emailed: boolean } | null>(null);
  const [notice, setNotice] = useState("");
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [confirm, setConfirm] = useState<{ user: OrgUser; status: "ACTIVE" | "INACTIVE" } | null>(null);
  const confirmingRequest = confirm?.user.status === "PENDING_APPROVAL";

  useEffect(() => {
    let cancelled = false;
    Promise.all([listUsers(), listInvitations(), listProviders()])
      .then(([userList, invitationList, providerList]) => {
        if (cancelled) return;
        setUsers(userList);
        setInvitations(invitationList);
        setProviders(providerList);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Users could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (users ?? []).filter((user) =>
      (!roleFilter || user.role === roleFilter) &&
      (!statusFilter || user.status === statusFilter) &&
      (!term || `${personName(user)} ${user.email}`.toLowerCase().includes(term)),
    );
  }, [users, search, roleFilter, statusFilter]);

  async function change(user: OrgUser, input: { role?: ApiRole; status?: "ACTIVE" | "INACTIVE" }, message: string) {
    setRowError(null);
    try {
      const updated = await updateUser(user.id, input);
      setUsers((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
      setNotice(message);
    } catch (changeError) {
      setRowError({ id: user.id, message: changeError instanceof Error ? changeError.message : "That change could not be saved." });
    }
  }

  /** For someone who lost their phone and recovery codes; also signs them out everywhere. */
  async function resetTwoFactor(user: OrgUser) {
    if (!window.confirm(`Turn off two-step sign-in for ${personName(user)}? They'll be signed out and can set it up again.`)) return;
    setRowError(null);
    try {
      await apiRequest(`/users/${encodeURIComponent(user.id)}/reset-two-factor`, { method: "POST" });
      setUsers((current) => current?.map((item) => (item.id === user.id ? { ...item, twoFactorEnabled: false } : item)) ?? null);
      setNotice(`Two-step sign-in was reset for ${personName(user)}.`);
    } catch (resetError) {
      setRowError({ id: user.id, message: resetError instanceof Error ? resetError.message : "It could not be reset." });
    }
  }

  const counts = useMemo(() => {
    const active = (users ?? []).filter((user) => user.status === "ACTIVE");
    const pending = (users ?? []).filter((user) => user.status === "PENDING_APPROVAL").length;
    return { pending, active: active.length, staff: active.filter((user) => user.role !== "PATIENT").length, patients: active.filter((user) => user.role === "PATIENT").length };
  }, [users]);

  return (
    <AdminSectionPage
      title="User Management"
      description="Invite staff, assign roles and control access. Every change is recorded in the audit log."
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="User management" className="inline-flex rounded-xl border border-line bg-surface p-1">
          {([["users", `Users (${users?.length ?? "…"})`], ["invitations", `Pending invitations (${invitations.length})`]] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${tab === key ? "bg-navy text-white" : "text-ink-muted hover:text-ink"}`}>
              {label}
            </button>
          ))}
        </div>
        <Button icon={<UserPlus className="size-4" aria-hidden="true" />} onClick={() => setInviting(true)}>Invite staff member</Button>
      </div>

      <StarterKeysCard />

      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {!users && !error && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Spinner size="sm" /> Loading users…</p>}

      {users && tab === "users" && counts.pending > 0 && statusFilter !== "PENDING_APPROVAL" && (
        <div className="mb-4">
          <Alert
            tone="warning"
            title={`${counts.pending} staff access ${counts.pending === 1 ? "request is" : "requests are"} waiting for approval`}
            action={
              <button type="button" onClick={() => setStatusFilter("PENDING_APPROVAL")} className="font-semibold text-brand-blue hover:text-teal">
                Review requests →
              </button>
            }
          >
            People who signed up through a staff portal can&apos;t sign in until you approve them. Check the requested role before approving.
          </Alert>
        </div>
      )}

      {users && tab === "users" && (
        <section className="rounded-2xl border border-line bg-surface shadow-(--medsync-shadow)">
          <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-center">
            <p className="text-sm text-ink-muted md:mr-auto">
              <strong className="text-ink">{counts.active}</strong> active · {counts.staff} staff · {counts.patients} patient portal accounts
            </p>
            <input aria-label="Search users" className={`${inlineFieldClass} w-full py-2 md:w-60`} placeholder="Search name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select aria-label="Role" className={`${inlineFieldClass} w-auto py-2`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as ApiRole | "")}>
              <option value="">All roles</option>
              {(Object.keys(ROLE_LABELS) as ApiRole[]).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
            </select>
            <select aria-label="Status" className={`${inlineFieldClass} w-auto py-2`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | "ACTIVE" | "INACTIVE" | "PENDING_APPROVAL")}>
              <option value="">Any status</option>
              <option value="PENDING_APPROVAL">Awaiting approval</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Deactivated</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-220 text-left text-sm">
              <thead className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-3">User</th>
                  <th scope="col" className="px-4 py-3">Role</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Last sign-in</th>
                  <th scope="col" className="px-4 py-3 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((user) => (
                  <tr key={user.id} className={user.status === "INACTIVE" ? "opacity-70" : ""}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={personName(user)} src={user.avatarUrl} size={34} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{personName(user)}{user.isSelf && <span className="ml-1.5 text-xs font-normal text-ink-muted">(you)</span>}</p>
                          <p className="truncate text-xs text-ink-muted">{user.email}{user.providerProfile ? ` · ${user.providerProfile.fullName}` : ""}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {user.role === "PATIENT" || user.isSelf || (user.role === "ADMIN" && !me.isSuperAdmin) ? (
                        <span className="text-ink">{ROLE_LABELS[user.role]}</span>
                      ) : (
                        <select aria-label={`Role for ${personName(user)}`} className={`${inlineFieldClass} w-auto py-1.5`} value={user.role}
                          onChange={(e) => void change(user, { role: e.target.value as ApiRole }, `${personName(user)} is now ${ROLE_LABELS[e.target.value as ApiRole]}. They were signed out so new permissions apply.`)}>
                          {roles.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {user.status === "PENDING_APPROVAL" ? (
                        <div>
                          <StatusBadge tone="warning">Awaiting approval</StatusBadge>
                          <p className="mt-1 text-xs text-ink-muted">{user.emailVerified ? "Email verified" : "Email not verified yet"}</p>
                        </div>
                      ) : user.status === "INACTIVE" ? <StatusBadge tone="neutral">Deactivated</StatusBadge>
                        : user.locked ? <StatusBadge tone="warning">Temporarily locked</StatusBadge>
                          : <StatusBadge tone="success">Active</StatusBadge>}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}</td>
                    <td className="px-4 py-3 text-right">
                      {!user.isSelf && user.status === "PENDING_APPROVAL" && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => setConfirm({ user, status: "ACTIVE" })}>Approve</Button>
                          <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirm({ user, status: "INACTIVE" })}>Decline</Button>
                        </div>
                      )}
                      {!user.isSelf && user.status !== "PENDING_APPROVAL" && (
                        user.status === "ACTIVE"
                          ? <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirm({ user, status: "INACTIVE" })}>Deactivate</Button>
                          : <Button size="sm" variant="secondary" onClick={() => setConfirm({ user, status: "ACTIVE" })}>Reactivate</Button>
                      )}
                      {user.locked && user.status === "ACTIVE" && !user.isSelf && (
                        <Button size="sm" variant="ghost" onClick={() => void change(user, { status: "ACTIVE" }, `Sign-in lock cleared for ${personName(user)}.`)}>Unlock</Button>
                      )}
                      {user.twoFactorEnabled && !user.isSelf && (
                        <Button size="sm" variant="ghost" onClick={() => void resetTwoFactor(user)}>Reset 2-step</Button>
                      )}
                      <Link href={`/dashboard/admin/audit-logs?user=${user.id}`} className="ml-1 inline-flex min-h-8 items-center rounded-md px-2 text-sm text-brand-blue hover:bg-surface-muted">
                        History
                      </Link>
                      {rowError?.id === user.id && <p role="alert" className="mt-1 text-xs font-medium text-red-600">{rowError.message}</p>}
                    </td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-ink-muted">No users match these filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {users && tab === "invitations" && (
        <section className="rounded-2xl border border-line bg-surface p-4 shadow-(--medsync-shadow)">
          {!invitations.length ? (
            <p className="py-8 text-center text-sm text-ink-muted">No pending invitations. Invite staff with the button above; patients are invited from their patient record.</p>
          ) : (
            <ul className="divide-y divide-line">
              {invitations.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">{invitation.email}</p>
                    <p className="text-xs text-ink-muted">
                      {ROLE_LABELS[invitation.role]} · invited by {personName(invitation.invitedBy)} on {formatDate(invitation.createdAt)} · expires {formatDate(invitation.expiresAt)}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" className="text-red-600" onClick={() => {
                    void revokeInvitation(invitation.id)
                      .then(() => {
                        setInvitations((current) => current.filter((item) => item.id !== invitation.id));
                        setNotice(`Invitation for ${invitation.email} revoked. Its link no longer works.`);
                      })
                      .catch((revokeError: unknown) => setError(revokeError instanceof Error ? revokeError.message : "Could not revoke the invitation."));
                  }}>
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">
            For security, invitation links are shown only once, when created. To resend, create a new invitation; the old link stops working.
          </p>
        </section>
      )}

      {inviting && (
        <InviteDialog
          providers={providers.filter((provider) => !provider.user)}
          onClose={() => setInviting(false)}
          onInvited={(invitation, url, emailed) => {
            setInviting(false);
            setInvitations((current) => [invitation, ...current.filter((item) => item.email !== invitation.email)]);
            setIssuedLink({ email: invitation.email, url, emailed });
          }}
        />
      )}
      {issuedLink && <LinkDialog email={issuedLink.email} url={issuedLink.url} emailed={issuedLink.emailed} onClose={() => setIssuedLink(null)} />}

      {confirm && (
        <Dialog
          open
          size="sm"
          onClose={() => setConfirm(null)}
          title={confirmingRequest
            ? confirm.status === "ACTIVE" ? `Approve ${personName(confirm.user)}?` : `Decline ${personName(confirm.user)}?`
            : confirm.status === "INACTIVE" ? `Deactivate ${personName(confirm.user)}?` : `Reactivate ${personName(confirm.user)}?`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button
                variant={confirm.status === "INACTIVE" ? "danger" : "primary"}
                onClick={() => {
                  const { user, status } = confirm;
                  setConfirm(null);
                  void change(
                    user,
                    { status },
                    confirmingRequest
                      ? status === "ACTIVE" ? `${personName(user)} was approved as ${ROLE_LABELS[user.role]} and can now sign in.` : `${personName(user)}'s request was declined.`
                      : status === "INACTIVE" ? `${personName(user)} was deactivated and signed out everywhere.` : `${personName(user)} can sign in again.`,
                  );
                }}
              >
                {confirmingRequest ? (confirm.status === "ACTIVE" ? "Approve" : "Decline") : confirm.status === "INACTIVE" ? "Deactivate" : "Reactivate"}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-6 text-ink-muted">
            {confirmingRequest
              ? confirm.status === "ACTIVE"
                ? `They'll be able to sign in as ${ROLE_LABELS[confirm.user.role]}${confirm.user.emailVerified ? "" : " once they verify their email"}. Change the role in the table first if the request was for the wrong one.`
                : "They won't be able to sign in. Their request is kept in the audit log."
              : confirm.status === "INACTIVE"
              ? "They'll be signed out on every device immediately and won't be able to sign in. Their records and history are kept."
              : "They'll be able to sign in again with their existing password. Any sign-in lock is cleared."}
          </p>
        </Dialog>
      )}
    </AdminSectionPage>
  );
}

function InviteDialog({
  providers,
  onClose,
  onInvited,
}: {
  providers: Provider[];
  onClose: () => void;
  onInvited: (invitation: Invitation, url: string, emailed: boolean) => void;
}) {
  const { isSuperAdmin } = useAuth().user;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ApiRole>("RECEPTIONIST");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [providerId, setProviderId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    setSaving(true);
    try {
      const result = await createInvitation({
        email: email.trim().toLowerCase(),
        role,
        firstName: firstName.trim() || undefined,
        lastName: lastName.trim() || undefined,
        providerId: role === "DOCTOR" && providerId ? providerId : undefined,
      });
      onInvited(result.invitation, `${window.location.origin}${result.acceptPath}`, result.delivery === "EMAIL");
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "The invitation could not be created.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Invite a staff member"
      description="They'll set their own password. Invitations expire after 7 days."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void submit()} loading={saving} loadingLabel="Creating…">Create invitation</Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField className="sm:col-span-2" label="Work email" type="email" data-autofocus maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
        <TextField label="First name" maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        <TextField label="Last name" maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)} />
        <div>
          <label htmlFor="invite-role" className="mb-1.5 block text-sm font-semibold text-ink">Role</label>
          <select id="invite-role" className={fieldControlClass} value={role} onChange={(e) => setRole(e.target.value as ApiRole)}>
            {rolesFor(isSuperAdmin).map((option) => <option key={option} value={option}>{ROLE_LABELS[option]}</option>)}
          </select>
        </div>
        {role === "DOCTOR" && (
          <div>
            <label htmlFor="invite-provider" className="mb-1.5 block text-sm font-semibold text-ink">Provider record (optional)</label>
            <select id="invite-provider" className={fieldControlClass} value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              <option value="">Link later</option>
              {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.fullName}</option>)}
            </select>
          </div>
        )}
      </div>
      {role === "ADMIN" && <div className="mt-4"><Alert tone="warning">Administrators can manage users, roles and organization settings.</Alert></div>}
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
    </Dialog>
  );
}

function LinkDialog({ email, url, emailed, onClose }: { email: string; url: string; emailed: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open onClose={onClose} title="Invitation created" description={`${emailed ? `We emailed this link to ${email}.` : `Send this link to ${email}.`} It works once and expires in 7 days.`}
      footer={<Button onClick={onClose}>Done</Button>}>
      <div className="flex gap-2">
        <input readOnly aria-label="Invitation link" className={`${fieldControlClass} font-mono text-xs`} value={url} onFocus={(e) => e.target.select()} />
        <Button
          variant="secondary"
          icon={copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          onClick={() => {
            void copyText(url).then(setCopied);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="mt-4">
        <Alert tone="info" title={emailed ? "Keep a copy if you need one" : "This link wasn't emailed"}>
          {emailed ? "If the email doesn't arrive, share the link through a secure channel." : "Share the link through a secure channel."} This is the only time it&apos;s shown; MedSync stores only a fingerprint of it.
        </Alert>
      </div>
    </Dialog>
  );
}
