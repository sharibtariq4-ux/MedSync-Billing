// Shared by several portals › Point Of Sale
// Part of this tab: Labels and colors for desk sale statuses.
import type { StatusTone } from "@/app/components/ui/StatusBadge";
import type { SaleSummary } from "@/app/lib/sales-client";

export const SALE_STATUS: Record<SaleSummary["status"], { label: string; tone: StatusTone }> = {
  OPEN: { label: "Balance due", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  VOID: { label: "Voided", tone: "neutral" },
};
