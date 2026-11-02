"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import WorkspacePage from "../../components/WorkspacePage";

type PaymentStatus = "Received" | "Posted" | "Reconciled" | "Exception";
type PaymentSource = "Insurance" | "Patient";
type PaymentMethod = "EFT" | "Check" | "Virtual Card" | "Credit Card" | "Cash";

type ClaimOption = {
  claimNumber: string;
  patientName: string;
  amount: number;
};

type Payment = {
  id: string;
  reference: string;
  source: PaymentSource;
  payerName: string;
  claimNumber: string;
  paymentDate: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  note: string;
  exceptionReason: string;
  createdAt: string;
  updatedAt: string;
};

type PaymentDraft = {
  reference: string;
  source: PaymentSource;
  payerName: string;
  claimNumber: string;
  paymentDate: string;
  method: PaymentMethod;
  amount: string;
  note: string;
};

const PAYMENT_STORAGE_KEY = "medsync-billing-payments-v1";
const CLAIM_STORAGE_KEY = "medsync-billing-claims-v1";

const STATUSES: PaymentStatus[] = [
  "Received",
  "Posted",
  "Reconciled",
  "Exception",
];

const METHODS: PaymentMethod[] = [
  "EFT",
  "Check",
  "Virtual Card",
  "Credit Card",
  "Cash",
];

const EMPTY_DRAFT: PaymentDraft = {
  reference: "",
  source: "Insurance",
  payerName: "",
  claimNumber: "",
  paymentDate: new Date().toISOString().slice(0, 10),
  method: "EFT",
  amount: "",
  note: "",
};

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const labelClass = "block text-sm font-medium text-slate-700";

function isStatus(value: unknown): value is PaymentStatus {
  return STATUSES.includes(value as PaymentStatus);
}

function isMethod(value: unknown): value is PaymentMethod {
  return METHODS.includes(value as PaymentMethod);
}

function isPaymentSource(value: unknown): value is PaymentSource {
  return value === "Insurance" || value === "Patient";
}

function isPayment(value: unknown): value is Payment {
  if (typeof value !== "object" || value === null) return false;

  const item = value as Record<string, unknown>;

  return (
    typeof item.id === "string" &&
    typeof item.reference === "string" &&
    isPaymentSource(item.source) &&
    typeof item.payerName === "string" &&
    typeof item.claimNumber === "string" &&
    typeof item.paymentDate === "string" &&
    isMethod(item.method) &&
    typeof item.amount === "number" &&
    Number.isFinite(item.amount) &&
    item.amount > 0 &&
    isStatus(item.status) &&
    typeof item.note === "string" &&
    typeof item.exceptionReason === "string" &&
    typeof item.createdAt === "string" &&
    typeof item.updatedAt === "string"
  );
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function formatDate(value: string) {
  if (!value) return "—";

  const date = new Date(`${value}T12:00:00`);

  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function statusClass(status: PaymentStatus) {
  switch (status) {
    case "Reconciled":
      return "bg-green-50 text-green-700";
    case "Posted":
      return "bg-blue-50 text-blue-700";
    case "Exception":
      return "bg-red-50 text-red-700";
    default:
      return "bg-amber-50 text-amber-800";
  }
}

function csvCell(value: string | number) {
  const text = String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;

  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function PaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [claimOptions, setClaimOptions] = useState<ClaimOption[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sourceFilter, setSourceFilter] = useState("All");
  const [methodFilter, setMethodFilter] = useState("All");

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PaymentDraft>({ ...EMPTY_DRAFT });
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [activePaymentId, setActivePaymentId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const timeoutId = window.setTimeout(() => {
      let savedPayments: Payment[] = [];
      let savedClaims: ClaimOption[] = [];

      try {
        const raw = window.localStorage.getItem(PAYMENT_STORAGE_KEY);

        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw);

          if (Array.isArray(parsed)) {
            savedPayments = parsed.filter(isPayment);
          }
        }
      } catch (error) {
        console.error("Could not load payments:", error);
      }

      try {
        const rawClaims = window.localStorage.getItem(CLAIM_STORAGE_KEY);

        if (rawClaims !== null) {
          const parsed: unknown = JSON.parse(rawClaims);

          if (Array.isArray(parsed)) {
            savedClaims = parsed
              .filter(
                (item) =>
                  item !== null &&
                  typeof item === "object" &&
                  typeof item.claimNumber === "string" &&
                  typeof item.patientName === "string" &&
                  typeof item.amount === "number" &&
                  Number.isFinite(item.amount)
              )
              .map((item) => ({
                claimNumber: item.claimNumber as string,
                patientName: item.patientName as string,
                amount: item.amount as number,
              }));
          }
        }
      } catch (error) {
        console.error("Could not load claim references:", error);
      }

      if (!cancelled) {
        setPayments(savedPayments);
        setClaimOptions(savedClaims);
        setHydrated(true);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;

    try {
      window.localStorage.setItem(
        PAYMENT_STORAGE_KEY,
        JSON.stringify(payments)
      );
    } catch (error) {
      console.error("Could not save payments:", error);
      window.setTimeout(() => {
        setNotice("Payments could not be saved. Check browser storage.");
      }, 0);
    }
  }, [payments, hydrated]);

  const filteredPayments = useMemo(() => {
    const query = search.trim().toLowerCase();

    return payments
      .filter((payment) => {
        const text = [
          payment.reference,
          payment.payerName,
          payment.claimNumber,
          payment.source,
          payment.method,
          payment.note,
          payment.exceptionReason,
        ]
          .join(" ")
          .toLowerCase();

        return (
          text.includes(query) &&
          (statusFilter === "All" || payment.status === statusFilter) &&
          (sourceFilter === "All" || payment.source === sourceFilter) &&
          (methodFilter === "All" || payment.method === methodFilter)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() -
          new Date(a.updatedAt).getTime()
      );
  }, [payments, search, statusFilter, sourceFilter, methodFilter]);

  const activePayment = payments.find(
    (payment) => payment.id === activePaymentId
  );

  const totalRecorded = payments.reduce(
    (sum, payment) => sum + payment.amount,
    0
  );

  const receivedTotal = payments
    .filter((payment) => payment.status === "Received")
    .reduce((sum, payment) => sum + payment.amount, 0);

  const postedTotal = payments
    .filter(
      (payment) =>
        payment.status === "Posted" || payment.status === "Reconciled"
    )
    .reduce((sum, payment) => sum + payment.amount, 0);

  const reconciledTotal = payments
    .filter((payment) => payment.status === "Reconciled")
    .reduce((sum, payment) => sum + payment.amount, 0);

  const exceptionCount = payments.filter(
    (payment) => payment.status === "Exception"
  ).length;

  function openCreateForm() {
    setEditingId(null);
    setDraft({ ...EMPTY_DRAFT });
    setFormError("");
    setNotice("");
    setShowForm(true);
  }

  function openEditForm(payment: Payment) {
    if (payment.status === "Reconciled" || payment.status === "Posted") {
      setNotice(
        "Posted or reconciled payments cannot be edited directly. Record an appropriate correction workflow instead."
      );
      return;
    }

    setActivePaymentId(null);
    setEditingId(payment.id);
    setFormError("");
    setNotice("");

    setDraft({
      reference: payment.reference,
      source: payment.source,
      payerName: payment.payerName,
      claimNumber: payment.claimNumber,
      paymentDate: payment.paymentDate,
      method: payment.method,
      amount: String(payment.amount),
      note: payment.note,
    });

    setShowForm(true);
  }

  function updateDraft<K extends keyof PaymentDraft>(
    key: K,
    value: PaymentDraft[K]
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFormError("");
  }

  function savePayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setNotice("");

    const reference = draft.reference.trim();
    const payerName = draft.payerName.trim();
    const amount = Number(draft.amount);
    const today = new Date().toISOString().slice(0, 10);

    if (!reference || !payerName || !draft.paymentDate) {
      setFormError("Reference, payer or patient name, and payment date are required.");
      return;
    }

    if (!draft.amount || !Number.isFinite(amount) || amount <= 0) {
      setFormError("Enter a valid payment amount greater than zero.");
      return;
    }

    if (draft.paymentDate > today) {
      setFormError("The payment date cannot be in the future.");
      return;
    }

    const duplicateReference = payments.some(
      (payment) =>
        payment.reference.toLowerCase() === reference.toLowerCase() &&
        payment.id !== editingId
    );

    if (duplicateReference) {
      setFormError("This payment reference already exists.");
      return;
    }

    if (
      draft.claimNumber &&
      !claimOptions.some(
        (claim) => claim.claimNumber === draft.claimNumber
      )
    ) {
      setFormError(
        "The selected claim is no longer available. Refresh and select a saved claim."
      );
      return;
    }

    const now = new Date().toISOString();

    if (editingId) {
      setPayments((current) =>
        current.map((payment) =>
          payment.id === editingId
            ? {
                ...payment,
                reference,
                source: draft.source,
                payerName,
                claimNumber: draft.claimNumber,
                paymentDate: draft.paymentDate,
                method: draft.method,
                amount,
                note: draft.note.trim(),
                status: "Received",
                exceptionReason: "",
                updatedAt: now,
              }
            : payment
        )
      );

      setNotice("Payment record updated and returned to Received status.");
    } else {
      const newPayment: Payment = {
        id: crypto.randomUUID(),
        reference,
        source: draft.source,
        payerName,
        claimNumber: draft.claimNumber,
        paymentDate: draft.paymentDate,
        method: draft.method,
        amount,
        note: draft.note.trim(),
        status: "Received",
        exceptionReason: "",
        createdAt: now,
        updatedAt: now,
      };

      setPayments((current) => [newPayment, ...current]);
      setNotice("Payment record saved as Received.");
    }

    setShowForm(false);
    setEditingId(null);
    setDraft({ ...EMPTY_DRAFT });
  }

  function transitionPayment(
    payment: Payment,
    nextStatus: PaymentStatus
  ) {
    const allowed =
      (payment.status === "Received" && nextStatus === "Posted") ||
      (payment.status === "Posted" &&
        (nextStatus === "Reconciled" || nextStatus === "Exception")) ||
      (payment.status === "Exception" && nextStatus === "Posted");

    if (!allowed) {
      setNotice("That payment status transition is not allowed.");
      return;
    }

    let exceptionReason = "";

    if (nextStatus === "Exception") {
      const reason = window.prompt(
        "Describe the discrepancy or reconciliation exception:"
      );

      if (reason === null) return;

      exceptionReason = reason.trim();

      if (!exceptionReason) {
        setNotice("Enter an exception reason to record this issue.");
        return;
      }
    } else if (payment.status === "Exception" && nextStatus === "Posted") {
      const confirmed = window.confirm(
        "Confirm that the exception has been investigated and the payment is ready for posting again."
      );

      if (!confirmed) return;
    } else {
      const message =
        nextStatus === "Posted"
          ? "Confirm this payment has been checked and is ready to be posted in this local record?"
          : "Confirm this payment has been matched against the relevant remittance or bank record?";

      if (!window.confirm(message)) return;
    }

    const now = new Date().toISOString();

    setPayments((current) =>
      current.map((item) =>
        item.id === payment.id
          ? {
              ...item,
              status: nextStatus,
              exceptionReason,
              updatedAt: now,
            }
          : item
      )
    );

    setNotice(
      `${payment.reference} status updated to ${nextStatus}. This is a local record; no external payment system was updated.`
    );
  }

  function deletePayment(payment: Payment) {
    if (payment.status !== "Received") {
      setNotice(
        "Only Received payment records can be deleted. Posted, reconciled, and exception records are preserved."
      );
      return;
    }

    const confirmed = window.confirm(
      `Delete payment ${payment.reference} from this browser?`
    );

    if (!confirmed) return;

    setPayments((current) =>
      current.filter((item) => item.id !== payment.id)
    );

    if (activePaymentId === payment.id) {
      setActivePaymentId(null);
    }

    setNotice(`${payment.reference} deleted from local browser storage.`);
  }

  function exportCsv() {
    if (filteredPayments.length === 0) {
      setNotice("No payment records match the current filters.");
      return;
    }

    const headers = [
      "Reference",
      "Source",
      "Payer or Patient",
      "Claim Number",
      "Payment Date",
      "Method",
      "Amount USD",
      "Status",
      "Exception Reason",
      "Notes",
    ];

    const rows = filteredPayments.map((payment) => [
      payment.reference,
      payment.source,
      payment.payerName,
      payment.claimNumber,
      payment.paymentDate,
      payment.method,
      payment.amount,
      payment.status,
      payment.exceptionReason,
      payment.note,
    ]);

    const csv = [
      headers.map(csvCell).join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\r\n");

    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `medsync-payments-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setNotice(`${filteredPayments.length} payment record(s) exported.`);
  }

  return (
    <WorkspacePage
      title="Payments & Reconciliation"
      description="Record payments, manage posting status, and track reconciliation exceptions."
    >
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Revenue cycle
            </p>
            <h2 className="mt-2 text-xl font-bold text-slate-900">
              Payment operations
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
              Register received payments, link them to saved claims, post
              reviewed records, and document reconciliation exceptions.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateForm}
            disabled={!hydrated}
            className="shrink-0 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            + Record payment
          </button>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="rounded-full bg-slate-100 px-3 py-1.5">
            {payments.length} total records
          </span>
          <span className="rounded-full bg-green-50 px-3 py-1.5 text-green-800">
            {payments.filter((p) => p.status === "Reconciled").length} reconciled
          </span>
          <span className="rounded-full bg-red-50 px-3 py-1.5 text-red-800">
            {exceptionCount} exceptions
          </span>
          <span className="rounded-full bg-blue-50 px-3 py-1.5 text-blue-800">
            {claimOptions.length} saved claims available
          </span>
        </div>
      </section>

      <section className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Total recorded",
            value: totalRecorded,
            description: "All payment records entered",
          },
          {
            label: "Awaiting posting",
            value: receivedTotal,
            description: "Received but not posted",
          },
          {
            label: "Posted",
            value: postedTotal,
            description: "Posted or reconciled",
          },
          {
            label: "Reconciled",
            value: reconciledTotal,
            description: "Marked as reconciled",
          },
        ].map((metric) => (
          <article
            key={metric.label}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <p className="text-sm font-medium text-slate-500">
              {metric.label}
            </p>
            <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {hydrated ? formatCurrency(metric.value) : "—"}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {metric.description}
            </p>
          </article>
        ))}
      </section>

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Payment register
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Search and manage locally recorded transactions.
            </p>
          </div>

          <button
            type="button"
            onClick={exportCsv}
            disabled={!hydrated || filteredPayments.length === 0}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className={labelClass}>
            Search
            <input
              className={inputClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Reference, payer, or claim..."
            />
          </label>

          <label className={labelClass}>
            Status
            <select
              className={inputClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="All">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>

          <label className={labelClass}>
            Payment source
            <select
              className={inputClass}
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
            >
              <option value="All">All sources</option>
              <option value="Insurance">Insurance</option>
              <option value="Patient">Patient</option>
            </select>
          </label>

          <label className={labelClass}>
            Method
            <select
              className={inputClass}
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
            >
              <option value="All">All methods</option>
              {METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>
        </div>

        {notice && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm leading-6 text-blue-900"
          >
            {notice}
          </p>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Payer / Patient</th>
                <th className="px-4 py-3 font-medium">Claim</th>
                <th className="px-4 py-3 font-medium">Date / Method</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredPayments.map((payment) => (
                <tr key={payment.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-slate-900">
                      {payment.reference}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {payment.source}
                    </p>
                  </td>

                  <td className="px-4 py-4">
                    <p className="font-medium text-slate-800">
                      {payment.payerName}
                    </p>
                    {payment.exceptionReason && (
                      <p className="mt-1 max-w-48 text-xs leading-5 text-red-700">
                        {payment.exceptionReason}
                      </p>
                    )}
                  </td>

                  <td className="px-4 py-4 text-slate-600">
                    {payment.claimNumber || "Unlinked"}
                  </td>

                  <td className="px-4 py-4">
                    <p className="whitespace-nowrap text-slate-700">
                      {formatDate(payment.paymentDate)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {payment.method}
                    </p>
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 font-semibold text-slate-900">
                    {formatCurrency(payment.amount)}
                  </td>

                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(
                        payment.status
                      )}`}
                    >
                      {payment.status}
                    </span>
                  </td>

                  <td className="px-4 py-4">
                    <div className="flex min-w-44 flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActivePaymentId(payment.id)}
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                      >
                        View
                      </button>

                      {(payment.status === "Received" ||
                        payment.status === "Exception") && (
                        <button
                          type="button"
                          onClick={() => openEditForm(payment)}
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                        >
                          Edit
                        </button>
                      )}

                      {payment.status === "Received" && (
                        <button
                          type="button"
                          onClick={() => transitionPayment(payment, "Posted")}
                          className="rounded-md border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                        >
                          Post
                        </button>
                      )}

                      {payment.status === "Posted" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              transitionPayment(payment, "Reconciled")
                            }
                            className="rounded-md border border-green-200 px-3 py-1.5 text-xs font-medium text-green-700 hover:bg-green-50"
                          >
                            Reconcile
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              transitionPayment(payment, "Exception")
                            }
                            className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Flag issue
                          </button>
                        </>
                      )}

                      {payment.status === "Exception" && (
                        <button
                          type="button"
                          onClick={() => transitionPayment(payment, "Posted")}
                          className="rounded-md border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}

              {hydrated && filteredPayments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        className="size-6"
                        aria-hidden="true"
                      >
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="M3 10h18M7 15h3" strokeLinecap="round" />
                      </svg>
                    </div>

                    <p className="mt-3 font-semibold text-slate-900">
                      {search ||
                      statusFilter !== "All" ||
                      sourceFilter !== "All" ||
                      methodFilter !== "All"
                        ? "No matching payments"
                        : "No payment records yet"}
                    </p>

                    <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">
                      {search ||
                      statusFilter !== "All" ||
                      sourceFilter !== "All" ||
                      methodFilter !== "All"
                        ? "Try changing your search or filters."
                        : "Record a payment to start using this workspace. No demonstration transactions have been added."}
                    </p>

                    {!search &&
                      statusFilter === "All" &&
                      sourceFilter === "All" &&
                      methodFilter === "All" && (
                        <button
                          type="button"
                          onClick={openCreateForm}
                          className="mt-4 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                        >
                          Record first payment
                        </button>
                      )}
                  </td>
                </tr>
              )}

              {!hydrated && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    Loading saved payments...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
          Records and summary totals reflect payments entered in this browser,
          not confirmed bank deposits or automatically imported payer transactions.
        </p>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-form-title"
            className="my-4 w-full max-w-2xl rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 sm:p-6">
              <div>
                <h2
                  id="payment-form-title"
                  className="text-xl font-bold text-slate-900"
                >
                  {editingId ? "Edit payment" : "Record payment"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Enter the information from the payment record you received.
                </p>
              </div>

              <button
                type="button"
                aria-label="Close payment form"
                onClick={() => setShowForm(false)}
                className="rounded-lg px-3 py-1.5 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            <form onSubmit={savePayment} className="p-5 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  Payment reference *
                  <input
                    className={inputClass}
                    value={draft.reference}
                    onChange={(e) => updateDraft("reference", e.target.value)}
                    maxLength={100}
                    placeholder="EFT or payment reference"
                    required
                  />
                </label>

                <label className={labelClass}>
                  Payment source *
                  <select
                    className={inputClass}
                    value={draft.source}
                    onChange={(e) =>
                      updateDraft("source", e.target.value as PaymentSource)
                    }
                  >
                    <option value="Insurance">Insurance</option>
                    <option value="Patient">Patient</option>
                  </select>
                </label>

                <label className={labelClass}>
                  Payer or patient name *
                  <input
                    className={inputClass}
                    value={draft.payerName}
                    onChange={(e) => updateDraft("payerName", e.target.value)}
                    maxLength={150}
                    required
                  />
                </label>

                <label className={labelClass}>
                  Link to saved claim
                  <select
                    className={inputClass}
                    value={draft.claimNumber}
                    onChange={(e) =>
                      updateDraft("claimNumber", e.target.value)
                    }
                  >
                    <option value="">No linked claim</option>
                    {claimOptions.map((claim) => (
                      <option
                        key={claim.claimNumber}
                        value={claim.claimNumber}
                      >
                        {claim.claimNumber} — {claim.patientName}
                      </option>
                    ))}
                  </select>
                  {claimOptions.length === 0 && (
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      No saved claim records were found.
                    </span>
                  )}
                </label>

                <label className={labelClass}>
                  Payment date *
                  <input
                    className={inputClass}
                    type="date"
                    value={draft.paymentDate}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) =>
                      updateDraft("paymentDate", e.target.value)
                    }
                    required
                  />
                </label>

                <label className={labelClass}>
                  Payment method *
                  <select
                    className={inputClass}
                    value={draft.method}
                    onChange={(e) =>
                      updateDraft("method", e.target.value as PaymentMethod)
                    }
                  >
                    {METHODS.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={labelClass}>
                  Amount received (USD) *
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={draft.amount}
                    onChange={(e) => updateDraft("amount", e.target.value)}
                    placeholder="0.00"
                    required
                  />
                </label>

                <label className={labelClass}>
                  Notes
                  <input
                    className={inputClass}
                    value={draft.note}
                    onChange={(e) => updateDraft("note", e.target.value)}
                    maxLength={1000}
                    placeholder="Optional reference notes"
                  />
                </label>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  {formError}
                </p>
              )}

              <p className="mt-4 text-xs leading-5 text-slate-500">
                Saving records the payment as Received. It does not initiate a
                charge, transfer money, or contact a bank, insurer, or patient.
              </p>

              <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  {editingId ? "Save changes" : "Save payment"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {activePayment && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-detail-title"
            className="my-4 w-full max-w-xl rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 sm:p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                  Payment details
                </p>
                <h2
                  id="payment-detail-title"
                  className="mt-2 text-xl font-bold text-slate-900"
                >
                  {activePayment.reference}
                </h2>
                <span
                  className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(
                    activePayment.status
                  )}`}
                >
                  {activePayment.status}
                </span>
              </div>

              <button
                type="button"
                aria-label="Close payment details"
                onClick={() => setActivePaymentId(null)}
                className="rounded-lg px-3 py-1.5 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            <div className="space-y-4 p-5 sm:p-6">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-sm text-slate-500">Recorded amount</p>
                <p className="mt-1 text-3xl font-bold text-slate-900">
                  {formatCurrency(activePayment.amount)}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Source", activePayment.source],
                  ["Payer / Patient", activePayment.payerName],
                  ["Claim reference", activePayment.claimNumber || "Unlinked"],
                  ["Payment date", formatDate(activePayment.paymentDate)],
                  ["Method", activePayment.method],
                  ["Created", formatDate(activePayment.createdAt.slice(0, 10))],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-lg border border-slate-200 p-3"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {label}
                    </p>
                    <p className="mt-1 wrap-break-word text-sm font-medium text-slate-900">
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              {activePayment.note && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Notes
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                    {activePayment.note}
                  </p>
                </div>
              )}

              {activePayment.exceptionReason && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                  <h3 className="text-sm font-semibold text-red-900">
                    Reconciliation exception
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-red-800">
                    {activePayment.exceptionReason}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                {activePayment.status === "Received" && (
                  <button
                    type="button"
                    onClick={() => openEditForm(activePayment)}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                )}

                {activePayment.status === "Received" && (
                  <button
                    type="button"
                    onClick={() =>
                      transitionPayment(activePayment, "Posted")
                    }
                    className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Post payment
                  </button>
                )}

                {activePayment.status === "Posted" && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        transitionPayment(activePayment, "Exception")
                      }
                      className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50"
                    >
                      Flag exception
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        transitionPayment(activePayment, "Reconciled")
                      }
                      className="rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700"
                    >
                      Mark reconciled
                    </button>
                  </>
                )}

                {activePayment.status === "Exception" && (
                  <button
                    type="button"
                    onClick={() =>
                      transitionPayment(activePayment, "Posted")
                    }
                    className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Resolve exception
                  </button>
                )}

                {activePayment.status === "Received" && (
                  <button
                    type="button"
                    onClick={() => deletePayment(activePayment)}
                    className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50"
                  >
                    Delete
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActivePaymentId(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      <p className="mt-5 text-xs leading-5 text-slate-500">
        Frontend development mode: these records are saved in this browser.
        Posting and reconciliation update local statuses only. They do not
        update the claim&apos;s balance or connect to a bank, payer, or remittance
        service yet.
      </p>
    </WorkspacePage>
  );
}
