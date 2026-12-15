import type { Customer, Invoice, InvoiceExportRow, OrderType, PaymentMethod } from '../../../shared/types';
import { toCsv } from '../../../shared/csv';
import { riyadhDateTime, riyadhDayOf } from '../../../shared/dates';
import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import { roundMoney } from '../../../shared/money';

/**
 * The sales screen's figures (R4.6d, moved from SalesView unchanged). They
 * are computed in the browser from the invoices the screen holds; the server
 * reports (R6) will take over. A credit note (381) counts against sales. The
 * ledger itself is searched by the server (owner, 2026-12-05): ledgerFilter.
 */

export type PeriodFilter = 'all' | 'today' | '7d' | 'month';
export type TypeFilter = 'all' | '388' | '381';

export interface LedgerFilters {
  search: string;
  period: PeriodFilter;
  type: TypeFilter;
  payment: 'all' | PaymentMethod;
}

const signOf = (inv: Invoice) => (inv.invoice_type_code === '381' ? -1 : 1);

export function salesMetrics(invoices: Invoice[], costOf: (productId: number) => number) {
  let grossSales = 0;
  let grossVat = 0;
  let returnsTotal = 0;
  let returnsVat = 0;
  let salesCount = 0;
  let returnsCount = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let netRevenueExVat = 0;
  let netCogs = 0;

  for (const inv of invoices) {
    const sign = signOf(inv);
    if (inv.invoice_type_code === '388') {
      grossSales += inv.grand_total;
      grossVat += inv.vat_total;
      salesCount += 1;
    } else if (inv.invoice_type_code === '381') {
      returnsTotal += inv.grand_total;
      returnsVat += inv.vat_total;
      returnsCount += 1;
    }
    cashTotal += sign * inv.cash_amount;
    cardTotal += sign * inv.card_amount;
    netRevenueExVat += sign * inv.subtotal;
    for (const item of inv.items ?? []) netCogs += sign * item.qty * costOf(item.product_id);
  }

  const grossProfit = roundMoney(netRevenueExVat - netCogs);
  return {
    netSales: roundMoney(grossSales - returnsTotal),
    returnsTotal: roundMoney(returnsTotal),
    salesCount,
    returnsCount,
    grossProfit,
    profitMargin: netRevenueExVat > 0 ? Number(((grossProfit / netRevenueExVat) * 100).toFixed(1)) : 0,
    cashTotal: Math.max(0, roundMoney(cashTotal)),
    cardTotal: Math.max(0, roundMoney(cardTotal)),
    netVat: roundMoney(grossVat - returnsVat),
  };
}

export type SalesMetrics = ReturnType<typeof salesMetrics>;

const DAY_MS = 86_400_000;
const addDays = (isoDate: string, days: number) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The ledger's choices as the server's filters (owner, 2026-12-05): the
 * period as Riyadh business days ending today (the last 7 days are today and
 * the 6 before it), the search as typed, trimmed.
 */
export function ledgerFilter(filters: LedgerFilters, search: string, today: string): InvoiceFilter {
  const period =
    filters.period === 'today'
      ? { from: today, to: today }
      : filters.period === '7d'
        ? { from: addDays(today, -6), to: today }
        : filters.period === 'month'
          ? { from: `${today.slice(0, 8)}01`, to: today }
          : {};
  const q = search.trim();
  return {
    ...(q ? { q } : {}),
    ...period,
    ...(filters.type !== 'all' ? { type: filters.type } : {}),
    ...(filters.payment !== 'all' ? { payment: filters.payment } : {}),
  };
}

export interface DailyRow {
  date: string;
  salesCount: number;
  returnsCount: number;
  netSales: number;
  netVat: number;
}

export interface ProductRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  netQty: number;
  netRevenueExVat: number;
  netCogs: number;
  profit: number;
  margin: number;
}

/** Each Riyadh day's sales, newest first, and the products by net revenue. */
export function salesAnalytics(invoices: Invoice[], costOf: (productId: number) => number): { dailyRows: DailyRow[]; topProducts: ProductRow[] } {
  const products = new Map<number, Omit<ProductRow, 'profit' | 'margin'>>();
  const days = new Map<string, DailyRow>();

  for (const inv of invoices) {
    const sign = signOf(inv);
    const date = riyadhDayOf(inv.created_at);
    const day = days.get(date) ?? { date, salesCount: 0, returnsCount: 0, netSales: 0, netVat: 0 };
    if (inv.invoice_type_code === '388') day.salesCount += 1;
    else if (inv.invoice_type_code === '381') day.returnsCount += 1;
    day.netSales += sign * inv.grand_total;
    day.netVat += sign * inv.vat_total;
    days.set(date, day);

    for (const item of inv.items ?? []) {
      const row = products.get(item.product_id) ?? {
        product_id: item.product_id,
        sku: item.sku,
        name_ar: item.name_ar,
        name_en: item.name_en,
        netQty: 0,
        netRevenueExVat: 0,
        netCogs: 0,
      };
      row.netQty += sign * item.qty;
      row.netRevenueExVat += sign * item.line_subtotal;
      row.netCogs += sign * item.qty * costOf(item.product_id);
      products.set(item.product_id, row);
    }
  }

  const topProducts = [...products.values()]
    .map((p) => {
      const profit = roundMoney(p.netRevenueExVat - p.netCogs);
      return { ...p, profit, margin: p.netRevenueExVat > 0 ? Number(((profit / p.netRevenueExVat) * 100).toFixed(1)) : 0 };
    })
    .sort((a, b) => b.netRevenueExVat - a.netRevenueExVat);
  const dailyRows = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { dailyRows, topProducts };
}

export type CustomerRow = Customer & { count: number; netTotal: number; lastDate: string };

/** Each customer with its number of sales and what it bought, net of returns. */
export function customerRows(customers: Customer[], invoices: Invoice[], search: string): CustomerRow[] {
  const q = search.trim().toLowerCase();
  const totals = new Map<number, { count: number; netTotal: number; lastDate: string }>();
  for (const inv of invoices) {
    if (!inv.customer_id) continue;
    const current = totals.get(inv.customer_id) ?? { count: 0, netTotal: 0, lastDate: '' };
    if (inv.invoice_type_code === '388') current.count += 1;
    current.netTotal += signOf(inv) * inv.grand_total;
    if (!current.lastDate || inv.created_at > current.lastDate) current.lastDate = inv.created_at;
    totals.set(inv.customer_id, current);
  }
  return customers
    .filter((c) => !q || [c.name_ar, c.name_en, c.vat_number, c.phone].some((text) => text.toLowerCase().includes(q)))
    .map((c) => ({ ...c, ...(totals.get(c.id) ?? { count: 0, netTotal: 0, lastDate: '' }) }));
}

/** The words of the ledger's CSV file: its headings, the two kinds of document, the payment methods, the order types. */
export interface LedgerCsvWords {
  csvHeadings: readonly string[];
  csvSale: string;
  csvCreditNote: string;
  payment: Record<PaymentMethod, string>;
  orderType: Record<OrderType, string>;
}

/**
 * The ledger's CSV file (R6.4): every document exported, in the user's
 * language, through the shared writer (safe from formulas, SEC-13). Amounts
 * are plain numbers and times Riyadh's YYYY-MM-DD HH:mm, so the sheet can add
 * and sort them; amounts as stored (a credit note's are positive, its type
 * says what it is).
 */
export function ledgerCsv(rows: readonly InvoiceExportRow[], words: LedgerCsvWords): string {
  const amount = (n: number) => n.toFixed(2);
  return toCsv([
    words.csvHeadings,
    ...rows.map((inv) => [
      inv.invoice_number,
      inv.invoice_type_code === '381' ? words.csvCreditNote : words.csvSale,
      riyadhDateTime(inv.created_at),
      inv.customer_name,
      inv.customer_vat,
      words.payment[inv.payment_method],
      // Empty for a document from before the choice (2026-12-15).
      inv.order_type ? words.orderType[inv.order_type] : '',
      amount(inv.subtotal),
      amount(inv.discount_total),
      amount(inv.vat_total),
      amount(inv.grand_total),
      amount(inv.cash_amount),
      amount(inv.card_amount),
      inv.related_invoice_number ?? '',
      inv.cashier_name ?? '',
    ]),
  ]);
}
