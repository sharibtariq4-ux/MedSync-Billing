// Shared by several portals › Account › Settings › Notifications · route /dashboard/settings/notifications
// Page: The Notifications settings page. Choose which notifications reach the user and where.
"use client";

import { useEffect, useState } from "react";
import Alert from "@/app/components/ui/Alert";
import Card from "@/app/components/ui/Card";
import Toggle from "@/app/components/ui/Toggle";
import { getRegistrationOptions, type NotificationCategory } from "@/app/lib/api-client";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { usePreferences } from "@/app/lib/hooks/usePreferences";
import { useSaveState } from "@/app/lib/hooks/useSaveState";

type Category = { key: NotificationCategory; label: string; description: string; staffOnly?: boolean; locked?: boolean };

const CATEGORIES: Category[] = [
  { key: "appointments", label: "Appointments", description: "Bookings, changes, cancellations and reminders." },
  { key: "patients", label: "Patient registrations", description: "New online sign-ups and patient record updates that need review.", staffOnly: true },
  { key: "billing", label: "Billing & claims", description: "Claim status changes, denials, statements and payments." },
  { key: "team", label: "Team & account", description: "Invitations accepted and changes to your team." , staffOnly: true },
  { key: "security", label: "Security alerts", description: "Password changes and sign-in activity. Always on in-app for your protection.", locked: true },
];

export default function NotificationSettingsPage() {
  const { user } = useAuth();
  const { preferences, update } = usePreferences();
  const save = useSaveState("Notification preferences saved.");
  const isPatient = user.role === "PATIENT";
  // Null until known, so the page never claims the wrong thing.
  const [emailReady, setEmailReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRegistrationOptions().then((options) => !cancelled && setEmailReady(options.emailDeliveryConfigured)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = CATEGORIES.filter((category) => !(isPatient && category.staffOnly));

  return (
    <>
      <Card title="Notification preferences" description="Choose what reaches you and where.">
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <th scope="col" className="px-5 py-3 sm:px-6">Category</th>
                <th scope="col" className="w-28 px-3 py-3 text-center">In-app</th>
                <th scope="col" className="w-28 px-5 py-3 text-center sm:px-6">Email</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {categories.map((category) => {
                const current = preferences.notifications[category.key];
                return (
                  <tr key={category.key}>
                    <th scope="row" className="px-5 py-4 text-left font-normal sm:px-6">
                      <span className="block font-semibold text-ink">{category.label}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-ink-muted">{category.description}</span>
                    </th>
                    <td className="px-3 py-4">
                      <div className="flex justify-center">
                        <Toggle
                          hideLabel
                          label={`${category.label} in-app`}
                          checked={current.inApp}
                          disabled={category.locked}
                          onChange={(inApp) => void save.run(() => update({ notifications: { [category.key]: { inApp } } }))}
                        />
                      </div>
                    </td>
                    <td className="px-5 py-4 sm:px-6">
                      <div className="flex justify-center">
                        <Toggle
                          hideLabel
                          label={`${category.label} email`}
                          checked={current.email}
                          onChange={(email) => void save.run(() => update({ notifications: { [category.key]: { email } } }))}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p role={save.status === "error" ? "alert" : "status"} className="mt-4 min-h-5 text-sm font-medium">
          {save.status === "saved" && <span className="text-emerald-600">{save.message}</span>}
          {save.status === "error" && <span className="text-red-600">{save.message} Your previous setting was restored.</span>}
        </p>
      </Card>

      {emailReady === true && (
        <Alert tone="info">To protect privacy, most notification emails only ask you to sign in. Appointment reminders include your visit time.</Alert>
      )}
      {emailReady === false && (
        <Alert tone="info" title="Email delivery isn't connected yet">
          Your email choices are saved and will start working once {user.organization.name} connects an email provider.
          Until then, notifications appear only in the bell menu.
        </Alert>
      )}
    </>
  );
}
