// Website › shared logic (lib)
// What it does: Talks to the API about products, packages, memberships, gift cards and desk sales.
import { apiRequest } from "./api-client";
import type { Superbill } from "./billing-edi-client";

/* Stage 7f: point of sale, products and stock, packages, memberships, gift cards, account credit. */

type Money = string;

export type Product = {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  kind: "PRODUCT" | "SERVICE";
  price: Money;
  taxRate: number;
  stock: number;
  reorderLevel: number | null;
  active: boolean;
  lowStock: boolean;
};
export type Offer = {
  id: string;
  kind: "PACKAGE" | "MEMBERSHIP";
  name: string;
  description: string | null;
  price: Money;
  taxRate: number;
  visits: number | null;
  visitType: string | null;
  validDays: number | null;
  billingInterval: "MONTHLY" | "YEARLY" | null;
  discountPercent: number | null;
  active: boolean;
};
export type Catalog = { products: Product[]; offers: Offer[]; paymentMethods: { base: string[]; custom: string[] }; canManage: boolean };

export const getCatalog = () => apiRequest<Catalog>("/catalog");
export const saveProduct = (id: string | null, input: Partial<Omit<Product, "id" | "price" | "lowStock" | "stock">> & { price?: number; openingStock?: number }) =>
  apiRequest<Product>(id ? `/products/${encodeURIComponent(id)}` : "/products", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });
export const adjustStock = (id: string, input: { change: number; reason: "RESTOCK" | "ADJUSTMENT"; note?: string }) =>
  apiRequest<Product>(`/products/${encodeURIComponent(id)}/stock`, { method: "POST", body: JSON.stringify(input) });
export type StockMovement = { id: string; change: number; reason: string; saleId: string | null; note: string | null; createdAt: string };
export const getStockHistory = (id: string) => apiRequest<StockMovement[]>(`/products/${encodeURIComponent(id)}/stock`);
export const saveOffer = (id: string | null, input: Partial<Omit<Offer, "id" | "price">> & { price?: number }) =>
  apiRequest<Offer>(id ? `/offers/${encodeURIComponent(id)}` : "/offers", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });
export const setPaymentMethods = (methods: string[]) =>
  apiRequest<{ base: string[]; custom: string[] }>("/payment-methods", { method: "PATCH", body: JSON.stringify({ methods }) });

export type SaleLineInput = {
  kind: "PRODUCT" | "PACKAGE" | "MEMBERSHIP" | "GIFT_CARD" | "CUSTOM";
  refId?: string;
  description?: string;
  quantity: number;
  unitPrice?: number;
  discountPercent?: number;
  taxRate?: number;
  recipientName?: string;
  recipientEmail?: string;
  message?: string;
};
export type TenderInput = { method: string; amount: number; reference?: string; giftCardCode?: string; creditMemoId?: string };
export type SaleInput = {
  patientId?: string;
  customerName?: string;
  lines: SaleLineInput[];
  discountReason?: string;
  tipAmount?: number;
  tipUserId?: string;
  tenders: TenderInput[];
  notes?: string;
};
export type Sale = {
  id: string;
  number: string;
  kind: "SALE" | "DUES" | "FEE";
  status: "OPEN" | "PAID" | "VOID";
  soldAt: string;
  patientId: string | null;
  customerName: string;
  practice: { name: string; streetAddress: string | null; city: string | null; region: string | null; postalCode: string | null; phone: string | null; taxId: string | null };
  lines: Array<{ kind: string; description: string; quantity: number; unitPrice: Money; discount: Money; taxRate: number; tax: Money; total: Money; giftCardCode: string | null }>;
  subtotal: Money;
  discountTotal: Money;
  discountReason: string | null;
  taxTotal: Money;
  tipAmount: Money;
  tipFor: string | null;
  total: Money;
  paid: Money;
  owed: Money;
  tenders: Array<{ method: string; amount: Money; reference: string | null; at: string; by: string | null }>;
  soldBy: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  changeDue?: Money;
};
export type SaleSummary = { id: string; number: string; kind: string; status: Sale["status"]; soldAt: string; patientId: string | null; customerName: string; items: string; total: Money; paid: Money; owed: Money };

export const createSale = (input: SaleInput) => apiRequest<Sale>("/sales", { method: "POST", body: JSON.stringify(input) });
export const listSales = (filter: { from?: string; to?: string; status?: string; patientId?: string; after?: string } = {}) => {
  const params = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const query = params.toString();
  return apiRequest<SaleSummary[]>(`/sales${query ? `?${query}` : ""}`);
};
export const getSale = (id: string) => apiRequest<Sale>(`/sales/${encodeURIComponent(id)}`);
export const getMySale = (id: string) => apiRequest<Sale>(`/portal/sales/${encodeURIComponent(id)}`);
export const paySale = (id: string, tenders: TenderInput[]) =>
  apiRequest<Sale>(`/sales/${encodeURIComponent(id)}/payments`, { method: "POST", body: JSON.stringify({ tenders }) });
export const voidSale = (id: string, reason: string) => apiRequest<Sale>(`/sales/${encodeURIComponent(id)}/void`, { method: "POST", body: JSON.stringify({ reason }) });

export type SalesReport = {
  from: string;
  to: string;
  sales: number;
  grossSales: Money;
  discounts: Money;
  tax: Money;
  tips: Money;
  collected: Money;
  outstanding: Money;
  byMethod: Array<{ method: string; total: Money }>;
  byKind: Array<{ kind: string; count: number; total: Money }>;
  tipsByStaff: Array<{ userId: string; name: string; total: Money }>;
  topProducts: Array<{ name: string; quantity: number; total: Money }>;
  giftCardLiability: { cards: number; outstanding: Money };
};
export const getSalesReport = (from: string, to: string) => apiRequest<SalesReport>(`/sales/report?from=${from}&to=${to}`);

export type GiftCard = {
  id: string;
  code: string;
  initialAmount: Money;
  balance: Money;
  status: "ACTIVE" | "VOID";
  recipientName: string | null;
  purchaser: { id: string; name: string } | null;
  expiresAt: string | null;
  createdAt: string;
};
export const listGiftCards = (q?: string, after?: string) =>
  apiRequest<GiftCard[]>(`/gift-cards?${new URLSearchParams({ ...(q ? { q } : {}), ...(after ? { after } : {}) }).toString()}`);
export const giftCardBalance = (code: string) =>
  apiRequest<{ code: string; balance: Money; status: string; expiresAt: string | null }>(`/gift-cards/balance/${encodeURIComponent(code)}`);
export const myGiftCardBalance = (code: string) =>
  apiRequest<{ code: string; balance: Money; status: string; expiresAt: string | null }>(`/portal/gift-cards/${encodeURIComponent(code)}`);
export type GiftCardDetail = Omit<GiftCard, "purchaser"> & { history: Array<{ id: string; amount: Money; kind: string; saleId: string | null; paymentId: string | null; note: string | null; createdAt: string }> };
export const getGiftCard = (id: string) => apiRequest<GiftCardDetail>(`/gift-cards/${encodeURIComponent(id)}`);
export const voidGiftCard = (id: string, reason: string) => apiRequest<GiftCardDetail>(`/gift-cards/${encodeURIComponent(id)}/void`, { method: "POST", body: JSON.stringify({ reason }) });

export type HeldPackage = {
  id: string;
  kind: "PACKAGE" | "MEMBERSHIP";
  name: string;
  price: Money;
  status: "ACTIVE" | "USED_UP" | "EXPIRED" | "CANCELLED";
  visitType: string | null;
  visitsTotal: number | null;
  visitsUsed: number;
  visitsLeft: number | null;
  discountPercent: number | null;
  billingInterval: string | null;
  startsAt: string;
  expiresAt: string | null;
  nextDueAt: string | null;
  periodStart: string | null;
};
export type Wallet = {
  packages: HeldPackage[];
  credits: Array<{ id: string; amount: Money; balance: Money; reason: string | null; status: "ACTIVE" | "VOID"; createdAt: string }>;
  creditAvailable: Money | null;
  giftCards: Array<{ id: string; code: string; initialAmount: Money; balance: Money; status: string; recipientName: string | null; createdAt: string }>;
  owed: Money | null;
  sales: Array<{ id: string; number: string; kind: string; status: Sale["status"]; soldAt: string; total: Money; owed: Money }>;
  /** Patient portal only: whether purchases can be paid online. */
  canPayOnline?: boolean;
};
export const getWallet = (patientId: string) => apiRequest<Wallet>(`/patients/${encodeURIComponent(patientId)}/wallet`);
export const getMyWallet = () => apiRequest<Wallet>("/portal/wallet");
export const issueCredit = (input: { patientId: string; amount: number; reason: string }) => apiRequest<{ id: string }>("/credit-memos", { method: "POST", body: JSON.stringify(input) });
export const voidCredit = (id: string, reason: string) => apiRequest<{ id: string }>(`/credit-memos/${encodeURIComponent(id)}/void`, { method: "POST", body: JSON.stringify({ reason }) });
export const cancelHeldPackage = (id: string) => apiRequest<{ cancelled: true }>(`/patient-packages/${encodeURIComponent(id)}/cancel`, { method: "POST" });

export type AppointmentPackages = {
  redeemed: { packageId: string; name: string; kind: string; at: string } | null;
  options: Array<{ id: string; name: string; kind: string; visitsLeft: number | null; expiresAt: string | null }>;
};
export const getAppointmentPackages = (appointmentId: string) => apiRequest<AppointmentPackages>(`/appointments/${encodeURIComponent(appointmentId)}/packages`);
export const redeemPackage = (appointmentId: string, patientPackageId: string) =>
  apiRequest<AppointmentPackages>(`/appointments/${encodeURIComponent(appointmentId)}/packages`, { method: "POST", body: JSON.stringify({ patientPackageId }) });
export const undoPackage = (appointmentId: string) => apiRequest<AppointmentPackages>(`/appointments/${encodeURIComponent(appointmentId)}/packages/undo`, { method: "POST" });

/* Insurance-friendly receipts (superbill plus payments). */
export type InsuranceReceipt = Superbill & {
  charged: Money;
  insurancePaid: Money;
  patientPaid: Money;
  patientPayments: Array<{ date: string; method: string; reference: string; amount: Money }>;
  claimNumbers: string[];
};
export const getReceipt = (encounterId: string) => apiRequest<InsuranceReceipt>(`/encounters/${encodeURIComponent(encounterId)}/receipt`);
export const listMyReceipts = () => apiRequest<Array<{ encounterId: string; serviceDate: string; provider: string; youPaid: Money }>>("/portal/receipts");
export const getMyReceipt = (encounterId: string) => apiRequest<InsuranceReceipt>(`/portal/receipts/${encodeURIComponent(encounterId)}`);

export const SALE_LINE_LABEL: Record<string, string> = {
  PRODUCT: "Product",
  PACKAGE: "Package",
  MEMBERSHIP: "Membership",
  DUES: "Membership dues",
  FEE: "Missed-visit fee",
  GIFT_CARD: "Gift card",
  CUSTOM: "Other",
};
export const listPatientReceipts = (patientId: string) =>
  apiRequest<Array<{ encounterId: string; serviceDate: string; provider: string; youPaid: Money }>>(`/patients/${encodeURIComponent(patientId)}/receipts`);
