// Shared by several portals › shared parts
// Part of this tab: The patient's place in today's waiting room, if they're in it.
"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import Card from "@/app/components/ui/Card";
import StatusBadge from "@/app/components/ui/StatusBadge";
import { getMyQueuePlace, type QueuePlace } from "@/app/lib/frontdesk-client";

const LABELS: Record<QueuePlace["status"], string> = {
  WAITING: "Waiting",
  CALLED: "Your turn",
  IN_SERVICE: "With doctor",
  SERVED: "Finished",
  REMOVED: "Removed",
  NO_SHOW: "Missed",
};

/** The patient's place in today's waiting room, if they're in it. Hidden otherwise. Refreshes by itself. */
export default function TodayQueueCard() {
  const [place, setPlace] = useState<QueuePlace | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      getMyQueuePlace().then((result) => !cancelled && setPlace(result)).catch(() => undefined);
    };
    const first = window.setTimeout(load, 0);
    const every = window.setInterval(load, 15_000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);

  if (!place) return null;
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null);
  return (
    <div className="mb-6" data-today-queue>
      <Card
        title="Today's waiting room"
        description={place.hospital}
        actions={<StatusBadge tone={place.status === "CALLED" ? "warning" : place.status === "WAITING" ? "info" : "neutral"}>{LABELS[place.status]}</StatusBadge>}
      >
        {place.status === "WAITING" ? (
          <div className="flex flex-wrap items-end gap-6 text-sm">
            <div><p className="text-ink-muted">Your number</p><p className="text-4xl font-black text-brand-blue">{place.position ?? "—"}</p></div>
            <div><p className="text-ink-muted">Ahead of you</p><p className="text-xl font-bold text-ink">{place.ahead}</p></div>
            <div><p className="text-ink-muted">Estimated wait</p><p className="text-xl font-bold text-ink">{place.estimatedMinutes !== null ? `~${place.estimatedMinutes} min` : "Not sure yet"}</p></div>
            {place.doctor && <div><p className="text-ink-muted">Doctor</p><p className="font-semibold text-ink">{place.doctor}</p></div>}
            {place.expectedAt && <div><p className="text-ink-muted">Appointment</p><p className="font-semibold text-ink">{time(place.expectedAt)}</p></div>}
          </div>
        ) : place.status === "CALLED" ? (
          <p className="flex items-center gap-2 font-semibold text-ink"><BellRing className="size-5 text-amber-500" aria-hidden="true" />It&apos;s your turn. Please go to {place.doctor ?? "the front desk"} now.</p>
        ) : (
          <p className="text-sm text-ink-muted">{place.status === "SERVED" ? "Your visit today is finished." : place.status === "IN_SERVICE" ? "You're with the doctor." : "You're no longer in today's waiting list."}</p>
        )}
      </Card>
    </div>
  );
}
