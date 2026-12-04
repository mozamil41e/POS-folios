import { DOCUMENT_TYPES } from '../../../../shared/constants.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import { REPORT_ROW_LIMIT, type ReportPeriod } from '../../../../shared/schemas/reports.ts';
import type {
  CustomerProfitReport,
  CustomerProfitRow,
  InvoiceTypeCode,
  ItemSalesRow,
  ReportList,
  SalesReportName,
  SalesReports,
} from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { reports, type InvoiceDayRow } from './repository.ts';

/**
 * The reports screen's sales and returns reports (R6.1b, owner 2026-12-05),
 * computed from every document of the period instead of the latest 100 the
 * screens load. Signed figures: a credit note counts against sales, on the
 * day it is issued (owner's option a, R3.3). Cost from each line's cost when
 * sold (it used to be today's cost price); null for users who may not see
 * costs. Money is rounded once, here.
 */

/** "All periods": every business day the columns can hold. */
const FIRST_DAY = '1000-01-01';
const LAST_DAY = '9999-12-31';
const bounds = (period: ReportPeriod) => ({ from: period.from ?? FIRST_DAY, to: period.to ?? LAST_DAY });

const SALE = DOCUMENT_TYPES.SALES_INVOICE;
const CREDIT = DOCUMENT_TYPES.CREDIT_NOTE;
const signOf = (type: string) => (type === CREDIT ? -1 : 1);
const roundQty = (value: number) => Math.round(value * 1000) / 1000;

/** At most REPORT_ROW_LIMIT rows (owner's option a); the count says how many there are. */
function capped<T>(rows: T[]): ReportList<T> {
  return { rows: rows.slice(0, REPORT_ROW_LIMIT), row_count: rows.length };
}

/** The period's sales and credit notes, summed (counts, before VAT, VAT, with VAT). */
function documentTotals(days: readonly InvoiceDayRow[]) {
  const of = (type: string) => {
    const rows = days.filter((d) => d.type === type);
    return {
      count: rows.reduce((n, r) => n + r.count, 0),
      net: sumMoney(rows.map((r) => r.net)),
      vat: sumMoney(rows.map((r) => r.vat)),
      total: sumMoney(rows.map((r) => r.total)),
    };
  };
  return { sales: of(SALE), returns: of(CREDIT) };
}

const typed = (type: string): InvoiceTypeCode => (type === CREDIT ? CREDIT : SALE);

async function dailySales(period: ReportPeriod): Promise<SalesReports['daily-sales']> {
  const { from, to } = bounds(period);
  const days = await reports.invoiceDays(kysely, from, to);
  const byDay = new Map<string, { sales: number; returns: number; subtotal: number; vat: number; total: number }>();
  for (const row of days) {
    const day = byDay.get(row.date) ?? { sales: 0, returns: 0, subtotal: 0, vat: 0, total: 0 };
    const sign = signOf(row.type);
    if (row.type === SALE) day.sales += row.count;
    else day.returns += row.count;
    day.subtotal += sign * row.net;
    day.vat += sign * row.vat;
    day.total += sign * row.total;
    byDay.set(row.date, day);
  }
  const { sales, returns } = documentTotals(days);
  return {
    days: [...byDay.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, d]) => ({ date, sales: d.sales, returns: d.returns, subtotal: roundMoney(d.subtotal), vat: roundMoney(d.vat), total: roundMoney(d.total) })),
    totals: {
      sales: sales.count,
      returns: returns.count,
      subtotal: roundMoney(sales.net - returns.net),
      vat: roundMoney(sales.vat - returns.vat),
      total: roundMoney(sales.total - returns.total),
    },
  };
}

async function paymentMethods(period: ReportPeriod): Promise<SalesReports['payment-methods']> {
  const { from, to } = bounds(period);
  const rows = await reports.invoicePayments(kysely, from, to);
  const sum = (type: string, pick: (r: (typeof rows)[number]) => number, method?: string) =>
    roundMoney(rows.filter((r) => r.type === type && (method === undefined || r.method === method)).reduce((s, r) => s + pick(r), 0));
  const invoices = (method: string) => rows.filter((r) => r.type === SALE && r.method === method).reduce((n, r) => n + r.count, 0);
  return {
    cash: { invoices: invoices('cash'), received: sum(SALE, (r) => r.cash), refunded: sum(CREDIT, (r) => r.cash) },
    card: { invoices: invoices('card'), received: sum(SALE, (r) => r.card), refunded: sum(CREDIT, (r) => r.card) },
    split: { invoices: invoices('split'), sales_total: sum(SALE, (r) => r.total, 'split'), returns_total: sum(CREDIT, (r) => r.total, 'split') },
  };
}

async function topItems(period: ReportPeriod, withCost: boolean): Promise<SalesReports['top-items']> {
  const { from, to } = bounds(period);
  const lines = await reports.itemsByType(kysely, from, to);
  const byProduct = new Map<number, ItemSalesRow & { cost: number }>();
  for (const line of lines) {
    const sign = signOf(line.type);
    const item = byProduct.get(line.product_id) ?? { product_id: line.product_id, sku: line.sku, name_ar: line.name_ar, name_en: line.name_en, qty: 0, revenue: 0, profit: null, cost: 0 };
    item.qty += sign * line.qty;
    item.revenue += sign * line.net;
    item.cost += sign * line.cost;
    byProduct.set(line.product_id, item);
  }
  const rows = [...byProduct.values()]
    .map(({ cost, ...item }) => ({
      ...item,
      qty: roundQty(item.qty),
      revenue: roundMoney(item.revenue),
      profit: withCost ? roundMoney(item.revenue - cost) : null,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty || a.product_id - b.product_id);
  return { ...capped(rows), totals: { qty: roundQty(rows.reduce((s, r) => s + r.qty, 0)), revenue: sumMoney(rows.map((r) => r.revenue)) } };
}

async function creditNotes(period: ReportPeriod): Promise<SalesReports['credit-notes']> {
  const { from, to } = bounds(period);
  const [days, docs] = await Promise.all([reports.invoiceDays(kysely, from, to), reports.documents(kysely, from, to, CREDIT, REPORT_ROW_LIMIT)]);
  const { returns } = documentTotals(days);
  return {
    rows: docs.map(({ invoice_type_code: _type, subtotal: _subtotal, ...doc }) => doc),
    row_count: returns.count,
    totals: { count: returns.count, subtotal: returns.net, vat: returns.vat, total: returns.total },
  };
}

async function returnedItems(period: ReportPeriod): Promise<SalesReports['returned-items']> {
  const { from, to } = bounds(period);
  // Only the credit notes' lines, filtered by the database: every period of a million invoices took 16 s, now 4 s (2026-12-05).
  const [lines, days] = await Promise.all([reports.itemsByType(kysely, from, to, CREDIT), reports.invoiceDays(kysely, from, to)]);
  const rows = lines
    .map((l) => ({ product_id: l.product_id, sku: l.sku, name_ar: l.name_ar, name_en: l.name_en, qty: roundQty(l.qty), total: roundMoney(l.total) }))
    .sort((a, b) => b.total - a.total || b.qty - a.qty || a.product_id - b.product_id);
  return {
    ...capped(rows),
    totals: { qty: roundQty(rows.reduce((s, r) => s + r.qty, 0)), total: sumMoney(rows.map((r) => r.total)), credit_notes: documentTotals(days).returns.count },
  };
}

async function customers(period: ReportPeriod): Promise<SalesReports['customers']> {
  const { from, to } = bounds(period);
  const [registered, groups, days] = await Promise.all([reports.customers(kysely), reports.customerTotals(kysely, from, to), reports.invoiceDays(kysely, from, to)]);
  const byCustomer = new Map<number, { invoices: number; total: number }>();
  for (const g of groups) {
    if (g.customer_id === null) continue;
    const c = byCustomer.get(g.customer_id) ?? { invoices: 0, total: 0 };
    if (g.type === SALE) c.invoices += g.count;
    c.total += signOf(g.type) * g.total;
    byCustomer.set(g.customer_id, c);
  }
  const rows = registered.map((c) => {
    const sold = byCustomer.get(c.id) ?? { invoices: 0, total: 0 };
    return { ...c, invoices: sold.invoices, total: roundMoney(sold.total) };
  });
  const { sales, returns } = documentTotals(days);
  return {
    ...capped(rows),
    totals: {
      customers: registered.length,
      registered_total: sumMoney(rows.map((r) => r.total)),
      // Before VAT plus VAT, as the screen always summed it.
      all_total: roundMoney(sales.net + sales.vat - returns.net - returns.vat),
      sales_count: sales.count,
    },
  };
}

/** A registered customer by id (whatever name its documents carry), a walk-in by the name on the document. */
const customerKey = (g: { customer_id: number | null; name: string }) => (g.customer_id !== null ? `c-${g.customer_id}` : `n-${g.name}`);

async function customerProfit(period: ReportPeriod, withCost: boolean): Promise<CustomerProfitReport> {
  const { from, to } = bounds(period);
  const [groups, costs] = await Promise.all([
    reports.customerTotals(kysely, from, to),
    withCost ? reports.customerCosts(kysely, from, to) : Promise.resolve([]),
  ]);
  const byKey = new Map<string, { customer_id: number | null; name: string; invoices: number; net: number; cost: number }>();
  for (const g of groups) {
    const key = customerKey(g);
    const c = byKey.get(key) ?? { customer_id: g.customer_id, name: g.name, invoices: 0, net: 0, cost: 0 };
    if (g.type === SALE) c.invoices += g.count;
    c.net += signOf(g.type) * g.net;
    if (g.name > c.name) c.name = g.name;
    byKey.set(key, c);
  }
  for (const k of costs) {
    const c = byKey.get(customerKey(k));
    if (c) c.cost += signOf(k.type) * k.cost;
  }
  const rows: CustomerProfitRow[] = [...byKey.values()]
    .map((c) => ({
      customer_id: c.customer_id,
      name: c.name,
      invoices: c.invoices,
      net_sales: roundMoney(c.net),
      cost: withCost ? roundMoney(c.cost) : null,
      profit: withCost ? roundMoney(c.net - c.cost) : null,
    }))
    .sort((a, b) => (b.profit ?? b.net_sales) - (a.profit ?? a.net_sales) || a.name.localeCompare(b.name));
  const netSales = sumMoney(rows.map((r) => r.net_sales));
  const cost = withCost ? sumMoney(rows.map((r) => r.cost ?? 0)) : null;
  return {
    ...capped(rows),
    totals: {
      invoices: rows.reduce((n, r) => n + r.invoices, 0),
      net_sales: netSales,
      cost,
      profit: cost === null ? null : roundMoney(netSales - cost),
    },
  };
}

async function grossProfit(period: ReportPeriod, withCost: boolean): Promise<SalesReports['gross-profit']> {
  const { from, to } = bounds(period);
  const [days, docs, costs] = await Promise.all([
    reports.invoiceDays(kysely, from, to),
    reports.documents(kysely, from, to, null, REPORT_ROW_LIMIT),
    withCost ? reports.costs(kysely, from, to) : Promise.resolve(new Map<string, number>()),
  ]);
  const lineCosts = withCost ? await reports.documentCosts(kysely, docs.map((d) => d.id)) : new Map<number, number>();
  const { sales, returns } = documentTotals(days);
  const netSales = roundMoney(sales.net - returns.net);
  const cost = withCost ? roundMoney((costs.get(SALE) ?? 0) - (costs.get(CREDIT) ?? 0)) : null;
  return {
    rows: docs.map((d) => {
      const sign = signOf(d.invoice_type_code);
      return {
        id: d.id,
        invoice_number: d.invoice_number,
        invoice_type_code: typed(d.invoice_type_code),
        created_at: d.created_at,
        customer_name: d.customer_name,
        revenue: roundMoney(sign * d.subtotal),
        cost: withCost ? roundMoney(sign * (lineCosts.get(d.id) ?? 0)) : null,
      };
    }),
    row_count: sales.count + returns.count,
    totals: { net_sales: netSales, cost, profit: cost === null ? null : roundMoney(netSales - cost) },
  };
}

/** The most a product may sell in the period and still be slow moving (as the screen always counted). */
const SLOW_MOVING_MAX = 2;

async function slowMovers(period: ReportPeriod, withCost: boolean): Promise<SalesReports['slow-movers']> {
  const { from, to } = bounds(period);
  const [products, sold] = await Promise.all([reports.stockedProducts(kysely), reports.sold(kysely, from, to)]);
  const rows = products
    .filter((p) => p.stock_qty > 0 && (sold.get(p.id)?.qty ?? 0) <= SLOW_MOVING_MAX)
    .map((p) => ({
      product_id: p.id,
      sku: p.sku,
      name_ar: p.name_ar,
      name_en: p.name_en,
      stock_qty: p.stock_qty,
      sold: roundQty(sold.get(p.id)?.qty ?? 0),
      last_sale: sold.get(p.id)?.lastDay ?? null,
      tied: p.stock_qty * p.cost_price,
    }))
    // Least sold first; then the most money tied up (by quantity for those who may not see costs).
    .sort((a, b) => a.sold - b.sold || (withCost ? b.tied - a.tied : b.stock_qty - a.stock_qty) || a.product_id - b.product_id)
    .map(({ tied, ...row }) => ({ ...row, capital: withCost ? roundMoney(tied) : null }));
  return {
    ...capped(rows),
    totals: {
      zero_sale: rows.filter((r) => r.sold === 0).length,
      capital: withCost ? sumMoney(rows.map((r) => r.capital ?? 0)) : null,
      stock_value: withCost ? sumMoney(products.map((p) => p.cost_price * Math.max(0, p.stock_qty))) : null,
    },
  };
}

/** Each report by the name in its path (GET /api/v1/reports/<name>). */
export const salesReports: { [K in SalesReportName]: (period: ReportPeriod, withCost: boolean) => Promise<SalesReports[K]> } = {
  'daily-sales': dailySales,
  'payment-methods': paymentMethods,
  'top-items': topItems,
  'credit-notes': creditNotes,
  'returned-items': returnedItems,
  customers,
  'customer-profit': customerProfit,
  'gross-profit': grossProfit,
  'slow-movers': slowMovers,
};

/** The paths, in the screen's order. */
export const SALES_REPORT_NAMES: readonly SalesReportName[] = [
  'daily-sales',
  'payment-methods',
  'top-items',
  'credit-notes',
  'returned-items',
  'customers',
  'customer-profit',
  'gross-profit',
  'slow-movers',
];
