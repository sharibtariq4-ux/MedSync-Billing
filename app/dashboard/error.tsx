"use client";

import ErrorMessage from "../components/ErrorMessage";

/** Keeps the menu on screen when one dashboard page fails. */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} home="/dashboard" />;
}
