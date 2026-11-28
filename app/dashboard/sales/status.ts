import type { StatusTone } from "../../components/ui/StatusBadge";
import type { SaleSummary } from "../../lib/sales-client";

export const SALE_STATUS: Record<SaleSummary["status"], { label: string; tone: StatusTone }> = {
  OPEN: { label: "Balance due", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  VOID: { label: "Voided", tone: "neutral" },
};
