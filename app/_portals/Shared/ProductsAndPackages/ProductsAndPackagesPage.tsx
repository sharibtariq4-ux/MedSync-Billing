// Shared by several portals › Products And Packages · route /dashboard/catalog
// Page: What the practice sells at the desk, stock levels, gift cards and accepted payment methods.
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import Alert from "@/app/components/ui/Alert";
import Button from "@/app/components/ui/Button";
import Card from "@/app/components/ui/Card";
import Dialog from "@/app/components/ui/Dialog";
import EmptyState from "@/app/components/ui/EmptyState";
import SegmentedTabs from "@/app/components/ui/SegmentedTabs";
import Spinner from "@/app/components/ui/Spinner";
import StatusBadge from "@/app/components/ui/StatusBadge";
import TextField, { fieldControlClass } from "@/app/components/ui/TextField";
import Toggle from "@/app/components/ui/Toggle";
import { useAuth } from "@/app/lib/auth/AuthProvider";
import { VISIT_TYPE_LABEL, formatDate, formatDateTime, formatMoney } from "@/app/lib/labels";
import {
  adjustStock,
  getCatalog,
  getGiftCard,
  getStockHistory,
  listGiftCards,
  saveOffer,
  saveProduct,
  setPaymentMethods,
  voidGiftCard,
  type Catalog,
  type GiftCard,
  type GiftCardDetail,
  type Offer,
  type Product,
  type StockMovement,
} from "@/app/lib/sales-client";
import LoadOlder from "@/app/_portals/Shared/components/LoadOlder";
import { PageHeader } from "@/app/_portals/Shared/components/WorkspacePage";

type Tab = "products" | "offers" | "gift-cards" | "methods";

/** What the practice sells at the desk, stock levels, gift cards and accepted payment methods. */
export default function CatalogPage() {
  const { can } = useAuth();
  const canManage = can("catalog.manage");
  const [tab, setTab] = useState<Tab>("products");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getCatalog()
      .then((result) => !cancelled && setCatalog(result))
      .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The catalog could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [reload]);
  const refresh = () => setReload((value) => value + 1);
  const low = catalog?.products.filter((product) => product.lowStock && product.active) ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Products & packages"
        description="Prices, stock, packages, memberships, gift cards and the payment methods you accept at the desk."
        actions={<Link href="/dashboard/sales" className="inline-flex h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-muted">Open point of sale</Link>}
      />
      {error && <div className="mb-6"><Alert tone="error">{error}</Alert></div>}
      {low.length > 0 && (
        <div className="mb-6">
          <Alert tone="warning" title="Time to reorder">
            {low.map((product) => `${product.name} (${product.stock} left)`).join(", ")}
          </Alert>
        </div>
      )}
      <div className="mb-6">
        <SegmentedTabs
          label="Catalog"
          value={tab}
          options={[
            { key: "products", label: "Products & services" },
            { key: "offers", label: "Packages & memberships" },
            { key: "gift-cards", label: "Gift cards" },
            { key: "methods", label: "Payment methods" },
          ]}
          onChange={setTab}
        />
      </div>
      {!catalog ? <div className="flex justify-center py-16 text-brand-blue"><Spinner label="Loading" /></div> : (
        <>
          {tab === "products" && <Products products={catalog.products} canManage={canManage} onChanged={refresh} />}
          {tab === "offers" && <Offers offers={catalog.offers} canManage={canManage} onChanged={refresh} />}
          {tab === "gift-cards" && <GiftCards canManage={canManage} />}
          {tab === "methods" && <Methods custom={catalog.paymentMethods.custom} canManage={canManage} onChanged={refresh} />}
        </>
      )}
    </>
  );
}

/* ---------- Products ---------- */

function Products({ products, canManage, onChanged }: { products: Product[]; canManage: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [stock, setStock] = useState<Product | null>(null);
  return (
    <Card title="Products & services" actions={canManage ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden="true" /> Add</Button> : undefined}>
      {!products.length ? <EmptyState title="Nothing to sell yet" description="Add retail products (counted stock) or self-pay services (no stock)." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">Name</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Price</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Tax</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Stock</th>
                <th scope="col" className="py-2 pl-3 font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id} className={`border-b border-line ${product.active ? "" : "opacity-60"}`}>
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-ink">{product.name}</span>
                    {product.sku && <span className="ml-2 font-mono text-xs text-ink-muted">{product.sku}</span>}
                    <span className="block text-xs text-ink-muted">{product.kind === "SERVICE" ? "Service" : "Product"}{product.active ? "" : " · inactive"}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-ink">{formatMoney(product.price)}</td>
                  <td className="px-3 py-2 text-right text-ink-muted">{product.taxRate ? `${product.taxRate}%` : "—"}</td>
                  <td className="px-3 py-2 text-right">
                    {product.kind === "SERVICE" ? <span className="text-ink-muted">—</span> : (
                      <span className={product.lowStock ? "inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300" : "text-ink"}>
                        {product.lowStock && <AlertTriangle className="size-3.5" aria-label="Low stock" />}
                        {product.stock}{product.reorderLevel !== null ? <span className="text-xs font-normal text-ink-muted"> / reorder at {product.reorderLevel}</span> : null}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    {canManage && (
                      <span className="inline-flex gap-2">
                        {product.kind === "PRODUCT" && <Button size="sm" variant="secondary" onClick={() => setStock(product)}>Stock</Button>}
                        <Button size="sm" variant="ghost" onClick={() => setEditing(product)}>Edit</Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ProductDialog product={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
      {stock && <StockDialog product={stock} onClose={() => setStock(null)} onSaved={() => { setStock(null); onChanged(); }} />}
    </Card>
  );
}

function ProductDialog({ product, onClose, onSaved }: { product: Product | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: product?.name ?? "",
    sku: product?.sku ?? "",
    description: product?.description ?? "",
    kind: product?.kind ?? ("PRODUCT" as Product["kind"]),
    price: product?.price ?? "",
    taxRate: String(product?.taxRate ?? 0),
    reorderLevel: product?.reorderLevel === null || product?.reorderLevel === undefined ? "" : String(product.reorderLevel),
    openingStock: "0",
    active: product?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={product ? `Edit ${product.name}` : "Add product or service"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            disabled={form.name.trim().length < 2 || form.price === ""}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await saveProduct(product?.id ?? null, {
                  name: form.name.trim(),
                  sku: form.sku.trim() || null,
                  description: form.description.trim() || null,
                  ...(product ? {} : { kind: form.kind, openingStock: form.kind === "PRODUCT" ? Number(form.openingStock) || 0 : undefined }),
                  price: Number(form.price),
                  taxRate: Number(form.taxRate) || 0,
                  reorderLevel: form.kind === "PRODUCT" && form.reorderLevel !== "" ? Number(form.reorderLevel) : null,
                  active: form.active,
                });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "It could not be saved.");
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        {!product && (
          <label className="block text-sm font-semibold text-ink sm:col-span-2">
            Type
            <select className={`${fieldControlClass} mt-1.5`} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as Product["kind"] })}>
              <option value="PRODUCT">Product (counted stock)</option>
              <option value="SERVICE">Self-pay service (no stock)</option>
            </select>
          </label>
        )}
        <TextField label="Name" value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <TextField label="SKU (optional)" value={form.sku} maxLength={60} onChange={(event) => setForm({ ...form, sku: event.target.value })} />
        <TextField label="Price" type="number" min={0} step={0.01} value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        <TextField label="Sales tax %" type="number" min={0} max={30} step={0.001} value={form.taxRate} onChange={(event) => setForm({ ...form, taxRate: event.target.value })} />
        {form.kind === "PRODUCT" && (
          <>
            {!product && <TextField label="Opening stock" type="number" min={0} value={form.openingStock} onChange={(event) => setForm({ ...form, openingStock: event.target.value })} />}
            <TextField label="Reorder when stock reaches (optional)" type="number" min={0} value={form.reorderLevel} onChange={(event) => setForm({ ...form, reorderLevel: event.target.value })} />
          </>
        )}
        <div className="sm:col-span-2"><TextField label="Description (optional)" value={form.description} maxLength={500} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
        {product && <div className="sm:col-span-2"><Toggle checked={form.active} onChange={(active) => setForm({ ...form, active })} label="Available to sell" /></div>}
      </div>
    </Dialog>
  );
}

function StockDialog({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState<"RESTOCK" | "ADJUSTMENT">("RESTOCK");
  const [change, setChange] = useState("");
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<StockMovement[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getStockHistory(product.id).then((rows) => !cancelled && setHistory(rows)).catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [product.id]);
  const REASON: Record<string, string> = { SALE: "Sold", RESTOCK: "Restocked", ADJUSTMENT: "Adjusted", RETURN: "Returned (sale voided)" };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Stock: ${product.name}`}
      description={`${product.stock} in stock now.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button
            loading={busy}
            disabled={!Number(change)}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await adjustStock(product.id, { change: Number(change), reason, note: note.trim() || undefined });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "Stock could not be updated.");
                setBusy(false);
              }
            }}
          >
            Update stock
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">
          What happened
          <select className={`${fieldControlClass} mt-1.5`} value={reason} onChange={(event) => setReason(event.target.value as "RESTOCK" | "ADJUSTMENT")}>
            <option value="RESTOCK">Delivery received (add)</option>
            <option value="ADJUSTMENT">Correction (add or remove)</option>
          </select>
        </label>
        <TextField label={reason === "RESTOCK" ? "Units received" : "Units (+ or −)"} type="number" value={change} onChange={(event) => setChange(event.target.value)} />
        <div className="sm:col-span-2"><TextField label={reason === "ADJUSTMENT" ? "Reason (required)" : "Note (optional)"} value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder={reason === "ADJUSTMENT" ? "Damaged, expired, recount…" : "Supplier, invoice number…"} /></div>
      </div>
      <p className="mb-2 mt-5 text-sm font-semibold text-ink">History</p>
      {!history ? <Spinner size="sm" /> : !history.length ? <p className="text-sm text-ink-muted">No movements yet.</p> : (
        <ul className="max-h-56 divide-y divide-line overflow-y-auto text-sm">
          {history.map((row) => (
            <li key={row.id} className="flex justify-between gap-3 py-1.5">
              <span className="text-ink">{REASON[row.reason] ?? row.reason}{row.note ? <span className="text-ink-muted"> · {row.note}</span> : null}<span className="block text-xs text-ink-muted">{formatDateTime(row.createdAt)}</span></span>
              <span className={`font-semibold ${row.change < 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-300"}`}>{row.change > 0 ? `+${row.change}` : row.change}</span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/* ---------- Packages & memberships ---------- */

function Offers({ offers, canManage, onChanged }: { offers: Offer[]; canManage: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState<Offer | "PACKAGE" | "MEMBERSHIP" | null>(null);
  return (
    <Card
      title="Packages & memberships"
      description="Packages are prepaid visits used up one at a time. Memberships raise dues each month or year (turn on Membership dues in Automations) and can include visits and a discount on products."
      actions={canManage ? (
        <span className="flex gap-2">
          <Button size="sm" onClick={() => setEditing("PACKAGE")}><Plus className="size-4" aria-hidden="true" /> Package</Button>
          <Button size="sm" variant="secondary" onClick={() => setEditing("MEMBERSHIP")}><Plus className="size-4" aria-hidden="true" /> Membership</Button>
        </span>
      ) : undefined}
    >
      {!offers.length ? <EmptyState title="No packages or memberships yet" /> : (
        <ul className="divide-y divide-line text-sm">
          {offers.map((offer) => (
            <li key={offer.id} className={`flex flex-wrap items-start justify-between gap-3 py-3 ${offer.active ? "" : "opacity-60"}`}>
              <div>
                <p className="font-semibold text-ink">{offer.name} <StatusBadge tone={offer.kind === "PACKAGE" ? "info" : "success"}>{offer.kind === "PACKAGE" ? "Package" : "Membership"}</StatusBadge>{!offer.active && <span className="ml-2 text-xs text-ink-muted">inactive</span>}</p>
                <p className="text-ink-muted">
                  {formatMoney(offer.price)}{offer.kind === "MEMBERSHIP" ? ` per ${offer.billingInterval === "YEARLY" ? "year" : "month"}` : ""}
                  {offer.visits ? ` · ${offer.visits} visit${offer.visits === 1 ? "" : "s"}${offer.kind === "MEMBERSHIP" ? " each period" : ""}` : ""}
                  {offer.visitType ? ` (${VISIT_TYPE_LABEL[offer.visitType as keyof typeof VISIT_TYPE_LABEL] ?? offer.visitType} only)` : ""}
                  {offer.validDays ? ` · valid ${offer.validDays} days` : ""}
                  {offer.discountPercent ? ` · ${offer.discountPercent}% off products` : ""}
                  {offer.taxRate ? ` · tax ${offer.taxRate}%` : ""}
                </p>
                {offer.description && <p className="text-xs text-ink-muted">{offer.description}</p>}
              </div>
              {canManage && <Button size="sm" variant="ghost" onClick={() => setEditing(offer)}>Edit</Button>}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <OfferDialog
          offer={typeof editing === "string" ? null : editing}
          kind={typeof editing === "string" ? editing : editing.kind}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
    </Card>
  );
}

function OfferDialog({ offer, kind, onClose, onSaved }: { offer: Offer | null; kind: Offer["kind"]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: offer?.name ?? "",
    description: offer?.description ?? "",
    price: offer?.price ?? "",
    taxRate: String(offer?.taxRate ?? 0),
    visits: offer?.visits ? String(offer.visits) : kind === "PACKAGE" ? "5" : "",
    visitType: offer?.visitType ?? "",
    validDays: offer?.validDays ? String(offer.validDays) : "",
    billingInterval: offer?.billingInterval ?? "MONTHLY",
    discountPercent: offer?.discountPercent ? String(offer.discountPercent) : "",
    active: offer?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = kind === "PACKAGE" ? "package" : "membership";
  return (
    <Dialog
      open
      onClose={onClose}
      title={offer ? `Edit ${offer.name}` : `New ${label}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            disabled={form.name.trim().length < 2 || form.price === "" || (kind === "PACKAGE" && !(Number(form.visits) > 0))}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await saveOffer(offer?.id ?? null, {
                  ...(offer ? {} : { kind }),
                  name: form.name.trim(),
                  description: form.description.trim() || null,
                  price: Number(form.price),
                  taxRate: Number(form.taxRate) || 0,
                  visits: form.visits ? Number(form.visits) : null,
                  visitType: form.visitType || null,
                  ...(kind === "PACKAGE"
                    ? { validDays: form.validDays ? Number(form.validDays) : null }
                    : { billingInterval: form.billingInterval as "MONTHLY" | "YEARLY", discountPercent: form.discountPercent ? Number(form.discountPercent) : null }),
                  active: form.active,
                });
                onSaved();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "It could not be saved.");
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label="Name" value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={kind === "PACKAGE" ? "e.g. 5 physio sessions" : "e.g. Wellness membership"} /></div>
        <TextField label={kind === "PACKAGE" ? "Price" : `Dues per ${form.billingInterval === "YEARLY" ? "year" : "month"}`} type="number" min={0} step={0.01} value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        <TextField label="Sales tax %" type="number" min={0} max={30} step={0.001} value={form.taxRate} onChange={(event) => setForm({ ...form, taxRate: event.target.value })} />
        {kind === "MEMBERSHIP" && (
          <label className="block text-sm font-semibold text-ink">
            Billed
            <select className={`${fieldControlClass} mt-1.5`} value={form.billingInterval} onChange={(event) => setForm({ ...form, billingInterval: event.target.value as "MONTHLY" | "YEARLY" })}>
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Yearly</option>
            </select>
          </label>
        )}
        <TextField label={kind === "PACKAGE" ? "Visits included" : "Visits included each period (optional)"} type="number" min={1} max={500} value={form.visits} onChange={(event) => setForm({ ...form, visits: event.target.value })} />
        <label className="block text-sm font-semibold text-ink">
          Visit type
          <select className={`${fieldControlClass} mt-1.5`} value={form.visitType} onChange={(event) => setForm({ ...form, visitType: event.target.value })}>
            <option value="">Any visit</option>
            {Object.entries(VISIT_TYPE_LABEL).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        {kind === "PACKAGE"
          ? <TextField label="Valid for (days, optional)" type="number" min={1} max={3650} value={form.validDays} onChange={(event) => setForm({ ...form, validDays: event.target.value })} />
          : <TextField label="Discount on products % (optional)" type="number" min={0} max={100} value={form.discountPercent} onChange={(event) => setForm({ ...form, discountPercent: event.target.value })} />}
        <div className="sm:col-span-2"><TextField label="Description (optional)" value={form.description} maxLength={500} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
        {offer && <div className="sm:col-span-2"><Toggle checked={form.active} onChange={(active) => setForm({ ...form, active })} label="Available to sell" /></div>}
      </div>
    </Dialog>
  );
}

/* ---------- Gift cards ---------- */

function GiftCards({ canManage }: { canManage: boolean }) {
  const [query, setQuery] = useState("");
  const [cards, setCards] = useState<GiftCard[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      listGiftCards(query.trim() || undefined)
        .then((rows) => {
          if (cancelled) return;
          setCards(rows);
          setError("");
        })
        .catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "Gift cards could not be loaded."));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, reload]);

  return (
    <Card title="Gift cards" description="Sell gift cards from the point of sale. They can pay for desk sales and for patients' insurance balances.">
      <div className="mb-4 max-w-sm"><TextField label="Find by code or recipient" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!cards ? <Spinner size="sm" /> : !cards.length ? <EmptyState title="No gift cards found" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">Code</th>
                <th scope="col" className="px-3 py-2 font-semibold">For / bought by</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Balance</th>
                <th scope="col" className="px-3 py-2 font-semibold">Sold</th>
                <th scope="col" className="py-2 pl-3 font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {cards.map((card) => (
                <tr key={card.id} className="border-b border-line">
                  <td className="py-2 pr-3 font-mono font-semibold text-ink">{card.code}</td>
                  <td className="px-3 py-2 text-ink">{card.recipientName ?? "—"}{card.purchaser && <span className="block text-xs text-ink-muted">Bought by {card.purchaser.name}</span>}</td>
                  <td className="px-3 py-2 text-right">{card.status === "VOID" ? <StatusBadge tone="neutral">Cancelled</StatusBadge> : <span className="text-ink">{formatMoney(card.balance)} <span className="text-xs text-ink-muted">of {formatMoney(card.initialAmount)}</span></span>}</td>
                  <td className="px-3 py-2 text-ink-muted">{formatDate(card.createdAt)}</td>
                  <td className="py-2 pl-3 text-right"><Button size="sm" variant="ghost" onClick={() => setOpen(card.id)}>History</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cards && <LoadOlder key={`${query}-${reload}`} rows={cards} load={(after) => listGiftCards(query.trim() || undefined, after)} onLoaded={setCards} />}
      {open && <GiftCardDialog id={open} canManage={canManage} onClose={() => setOpen(null)} onChanged={() => setReload((value) => value + 1)} />}
    </Card>
  );
}

function GiftCardDialog({ id, canManage, onClose, onChanged }: { id: string; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const [card, setCard] = useState<GiftCardDetail | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getGiftCard(id).then((result) => !cancelled && setCard(result)).catch((loadError: unknown) => !cancelled && setError(loadError instanceof Error ? loadError.message : "The gift card could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [id]);
  const KIND: Record<string, string> = { ISSUE: "Sold", REDEEM: "Spent", RESTORE: "Put back", VOID: "Cancelled" };
  return (
    <Dialog open onClose={onClose} title={card ? `Gift card ${card.code}` : "Gift card"} description={card ? `${formatMoney(card.balance)} left of ${formatMoney(card.initialAmount)}` : undefined}>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {!card ? <Spinner size="sm" /> : (
        <>
          <ul className="divide-y divide-line text-sm">
            {card.history.map((row) => (
              <li key={row.id} className="flex justify-between gap-3 py-1.5">
                <span className="text-ink">{KIND[row.kind] ?? row.kind}{row.note ? <span className="text-ink-muted"> · {row.note}</span> : null}<span className="block text-xs text-ink-muted">{formatDateTime(row.createdAt)}</span></span>
                <span className={`font-semibold ${Number(row.amount) < 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-300"}`}>{Number(row.amount) > 0 ? "+" : ""}{formatMoney(row.amount)}</span>
              </li>
            ))}
          </ul>
          {canManage && card.status === "ACTIVE" && (
            <div className="mt-5 space-y-2 border-t border-line pt-4">
              <TextField label="Cancel this card: reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} placeholder="Lost, refunded, sold in error…" />
              <Button
                variant="danger"
                size="sm"
                loading={busy}
                disabled={reason.trim().length < 3}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setCard(await voidGiftCard(card.id, reason.trim()));
                    onChanged();
                  } catch (voidError) {
                    setError(voidError instanceof Error ? voidError.message : "The card could not be cancelled.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Cancel gift card
              </Button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

/* ---------- Payment methods ---------- */

function Methods({ custom, canManage, onChanged }: { custom: string[]; canManage: boolean; onChanged: () => void }) {
  const [methods, setMethods] = useState(custom);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const dirty = methods.join("|") !== custom.join("|");
  return (
    <Card title="Payment methods" description="Cash, check, card (on your terminal), gift card and account credit are built in. Add the other ways your patients pay, such as HSA/FSA cards or bank transfer.">
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {saved && !dirty && <div className="mb-4"><Alert tone="success">Saved.</Alert></div>}
      <ul className="mb-4 flex flex-wrap gap-2">
        {methods.map((method) => (
          <li key={method} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm text-ink">
            {method}
            {canManage && <button type="button" aria-label={`Remove ${method}`} className="text-ink-muted hover:text-red-600" onClick={() => setMethods(methods.filter((item) => item !== method))}>×</button>}
          </li>
        ))}
        {!methods.length && <li className="text-sm text-ink-muted">No extra methods yet.</li>}
      </ul>
      {canManage && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-64"><TextField label="New method" value={draft} maxLength={40} onChange={(event) => setDraft(event.target.value)} placeholder="e.g. HSA/FSA card" /></div>
          <Button variant="secondary" disabled={!draft.trim() || methods.includes(draft.trim())} onClick={() => { setMethods([...methods, draft.trim()]); setDraft(""); }}>Add</Button>
          <Button
            loading={busy}
            disabled={!dirty}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await setPaymentMethods(methods);
                setSaved(true);
                onChanged();
              } catch (saveError) {
                setError(saveError instanceof Error ? saveError.message : "Payment methods could not be saved.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      )}
    </Card>
  );
}
