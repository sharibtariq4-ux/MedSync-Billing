// Website › shared component (components › billing)
// What it does: A printable receipt for a desk sale.
"use client";

import { formatDateTime, formatMoney, paymentMethodLabel } from "../../lib/labels";
import { exactMoney } from "../../lib/money";
import type { Sale } from "../../lib/sales-client";

/** A printable desk-sale receipt, for staff and for the patient's own copy. */
export default function SaleReceipt({ sale }: { sale: Sale }) {
  const place = [sale.practice.city, [sale.practice.region, sale.practice.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <article className="mx-auto max-w-xl rounded-2xl bg-white p-8 text-slate-900 shadow-sm ring-1 ring-line print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0">
      <header className="border-b border-slate-300 pb-4 text-center">
        <p className="text-lg font-bold">{sale.practice.name}</p>
        {sale.practice.streetAddress && <p className="text-sm">{sale.practice.streetAddress}</p>}
        {place && <p className="text-sm">{place}</p>}
        {sale.practice.phone && <p className="text-sm">{sale.practice.phone}</p>}
        <p className="mt-3 text-sm font-semibold uppercase tracking-wide">{sale.kind === "DUES" ? "Membership invoice" : sale.kind === "FEE" ? "Invoice" : "Receipt"} {sale.number}</p>
        <p className="text-xs text-slate-500">{formatDateTime(sale.soldAt)} · {sale.customerName}</p>
        {sale.status === "VOID" && <p className="mt-2 text-sm font-bold text-red-700">VOIDED{sale.voidReason ? `: ${sale.voidReason}` : ""}</p>}
      </header>

      <table className="mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-slate-300 text-left text-xs uppercase text-slate-500">
            <th className="py-1">Item</th>
            <th className="py-1 text-right">Qty</th>
            <th className="py-1 text-right">Price</th>
            <th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((line, index) => (
            <tr key={`${line.description}-${index}`} className="border-b border-slate-200 align-top">
              <td className="py-1.5 pr-2">
                {line.description}
                {Number(line.discount) > 0 && <span className="block text-xs text-slate-500">Discount −{exactMoney(line.discount)}</span>}
                {Number(line.tax) > 0 && <span className="block text-xs text-slate-500">Tax {line.taxRate}%: {exactMoney(line.tax)}</span>}
                {line.giftCardCode && <span className="block font-mono text-xs font-semibold">Code {line.giftCardCode}</span>}
              </td>
              <td className="py-1.5 text-right">{line.quantity}</td>
              <td className="py-1.5 text-right">{exactMoney(line.unitPrice)}</td>
              <td className="py-1.5 text-right">{exactMoney(line.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto mt-4 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
        <dt>Subtotal</dt><dd className="text-right">{exactMoney(sale.subtotal)}</dd>
        {Number(sale.discountTotal) > 0 && <><dt>Discounts{sale.discountReason ? ` (${sale.discountReason})` : ""}</dt><dd className="text-right">−{exactMoney(sale.discountTotal)}</dd></>}
        {Number(sale.taxTotal) > 0 && <><dt>Tax</dt><dd className="text-right">{exactMoney(sale.taxTotal)}</dd></>}
        {Number(sale.tipAmount) > 0 && <><dt>Tip{sale.tipFor ? ` for ${sale.tipFor}` : ""}</dt><dd className="text-right">{exactMoney(sale.tipAmount)}</dd></>}
        <dt className="font-bold">Total</dt><dd className="text-right font-bold">{formatMoney(sale.total)}</dd>
        {sale.tenders.map((tender, index) => (
          <div key={`${tender.method}-${index}`} className="contents text-slate-600">
            <dt>Paid · {paymentMethodLabel(tender.method)}{tender.reference ? ` (${tender.reference})` : ""}</dt>
            <dd className="text-right">{exactMoney(tender.amount)}</dd>
          </div>
        ))}
        {sale.status !== "VOID" && Number(sale.owed) > 0 && <><dt className="font-bold text-red-700">Balance due</dt><dd className="text-right font-bold text-red-700">{formatMoney(sale.owed)}</dd></>}
      </dl>

      <footer className="mt-6 border-t border-slate-300 pt-3 text-center text-xs text-slate-500">
        {sale.practice.taxId && <p>Tax ID {sale.practice.taxId}</p>}
        {sale.soldBy && <p>Served by {sale.soldBy}</p>}
        <p>Thank you.</p>
      </footer>
    </article>
  );
}
