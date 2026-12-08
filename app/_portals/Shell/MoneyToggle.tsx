// Dashboard frame (all portals)
// What it does: Shows amounts in both currencies, or only in the hospital's own.
"use client";

import { useState } from "react";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { useT } from "@/app/lib/language";
import { hasExchangeRate, setShowsBothCurrencies, showsBothCurrencies } from "@/app/lib/money";

/** Shows amounts in both currencies, or only in the hospital's own. Hidden until there's a rate. */
export default function MoneyToggle({ className = "" }: { className?: string }) {
  const t = useT();
  const { user } = useAuth();
  const [both] = useState(showsBothCurrencies);
  if (!hasExchangeRate()) return null;
  const own = user.organization.currency;
  return (
    <button
      type="button"
      aria-pressed={both}
      title={t(both ? "Show only your hospital's currency" : "Show both currencies")}
      onClick={() => {
        setShowsBothCurrencies(!both);
        // Amounts are all over the page, so load it again with the new setting.
        window.location.reload();
      }}
      className={`rounded-xl px-2.5 py-2 text-xs font-bold text-ink-muted hover:bg-surface-muted hover:text-ink ${className}`}
      dir="ltr"
    >
      {both ? "PKR + USD" : own}
    </button>
  );
}
