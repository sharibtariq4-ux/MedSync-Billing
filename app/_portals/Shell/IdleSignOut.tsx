// Dashboard frame (all portals)
// What it does: Signs the user out after the organization's inactivity limit, with a one-minute warning.
"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/app/components/ui/Button";
import Dialog from "@/app/components/ui/Dialog";
import { useAuth } from "@/app/lib/auth/AuthProvider";

const ACTIVITY_KEY = "medsync-last-activity";
const WARNING_SECONDS = 60;
const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove"] as const;

function readShared(): number {
  try {
    return Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Signs the user out after the organization's inactivity limit, with a one-minute
 * warning. Activity in any open MedSync tab keeps every tab signed in.
 */
export default function IdleSignOut() {
  const { user, signOut } = useAuth();
  const limitMs = Math.max(5, user.organization.idleTimeoutMinutes ?? 15) * 60_000;
  const last = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const signingOut = useRef(false);

  useEffect(() => {
    last.current = Date.now();
    let lastWrite = 0;
    const mark = () => {
      const now = Date.now();
      last.current = now;
      // Share at most every few seconds so mouse movement doesn't hammer storage.
      if (now - lastWrite > 5_000) {
        lastWrite = now;
        try {
          window.localStorage.setItem(ACTIVITY_KEY, String(now));
        } catch {
          // Private mode: this tab still tracks its own activity.
        }
      }
    };
    for (const event of EVENTS) window.addEventListener(event, mark, { passive: true });

    const timer = window.setInterval(() => {
      const latest = Math.max(last.current, readShared());
      const remaining = limitMs - (Date.now() - latest);
      if (remaining <= 0) {
        if (!signingOut.current) {
          signingOut.current = true;
          void signOut();
        }
        return;
      }
      setSecondsLeft(remaining <= WARNING_SECONDS * 1000 ? Math.ceil(remaining / 1000) : null);
    }, 1_000);

    return () => {
      for (const event of EVENTS) window.removeEventListener(event, mark);
      window.clearInterval(timer);
    };
  }, [limitMs, signOut]);

  if (secondsLeft === null) return null;
  return (
    <Dialog
      open
      size="sm"
      onClose={() => setSecondsLeft(null)}
      title="Are you still there?"
      description={`For privacy you'll be signed out in ${secondsLeft} second${secondsLeft === 1 ? "" : "s"}.`}
      footer={
        <>
          <Button variant="secondary" onClick={() => void signOut()}>Sign out now</Button>
          <Button
            onClick={() => {
              last.current = Date.now();
              try {
                window.localStorage.setItem(ACTIVITY_KEY, String(last.current));
              } catch {
                // Ignored.
              }
              setSecondsLeft(null);
            }}
          >
            Stay signed in
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">Unsaved changes on this page may be lost.</p>
    </Dialog>
  );
}
