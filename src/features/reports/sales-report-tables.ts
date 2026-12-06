import { riyadhDateTime } from '../../../shared/dates';
import { roundMoney } from '../../../shared/money';
import type { Language, SalesReports } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import type { ReportDataset, ReportRow } from './dataset';
import { salesReportsMessages, type SalesReportsWords } from './sales-reports-messages';

/**
 * The tables of the sales and returns reports (R6.1b, 2026-12-05): the
 * server's figures in the columns, indicators and totals the reports screen
 * always showed. A figure not there yet (undefined) or hidden from the user
 * (null) shows as a dash.
 */
export interface Format {
  w: SalesReportsWords;
  lang: Language;
  money: (n: number) => string;
  num: (n: number) => string;
  /** A figure that may be hidden (null) or not there yet (undefined). */
  opt: (n: number | null | undefined, as: (n: number) => string) => string;
  percent: (part: number | null | undefined, whole: number) => string;
}

export function formatFor(lang: Language): Format {
  const w = salesReportsMessages[lang];
  return {
    w,
    lang,
    money: (n) => formatMoney(n, lang),
    num: (n) => n.toFixed(2),
    opt: (n, as) => (n === null || n === undefined ? w.dash : as(n)),
    percent: (part, whole) => (part === null || part === undefined ? w.dash : `${(whole > 0 ? (part / whole) * 100 : 0).toFixed(1)}%`),
  };
}

const base = (title: string, subtitle: string, supportsSearch: boolean) => ({ title, subtitle, supportsDateFilter: true, supportsSearch, supportsVoucherCreate: false });
const nameIn = (lang: Language, row: { name_ar: string; name_en: string }) => (lang === 'ar' ? row.name_ar : row.name_en || row.name_ar);

export function dailySales(d: SalesReports['daily-sales'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.dailyTitle, w.dailySubtitle, false),
    kpis: [
      { label: w.activeDays, value: d ? String(d.days.length) : w.dash, tone: 'slate' },
      { label: w.salesCount, value: t ? String(t.sales) : w.dash, tone: 'slate' },
      { label: w.netSalesInclVat, value: f.opt(t?.total, f.money), tone: 'emerald' },
      { label: w.dailyAverage, value: d && t ? f.money(d.days.length > 0 ? t.total / d.days.length : 0) : w.dash, tone: 'emerald' },
    ],
    columns: [
      { key: 'day', label: w.date, align: 'start', mono: true },
      { key: 'count', label: w.daySales, align: 'center', mono: true },
      { key: 'returns', label: w.dayReturns, align: 'center', mono: true },
      { key: 'netSub', label: w.subtotal, align: 'end', mono: true },
      { key: 'vat', label: w.vat, align: 'end', mono: true },
      { key: 'grand', label: w.netTotal, align: 'end', mono: true },
    ],
    rows: (d?.days ?? []).map((day) => ({
      id: day.date,
      searchBlob: day.date,
      cells: { day: day.date, count: String(day.sales), returns: String(day.returns), netSub: f.num(day.subtotal), vat: f.num(day.vat), grand: f.num(day.total) },
    })),
    ...(t ? { totals: { day: w.totals, count: String(t.sales), returns: String(t.returns), netSub: f.num(t.subtotal), vat: f.num(t.vat), grand: f.num(t.total) } } : {}),
  };
}

export function paymentMethods(d: SalesReports['payment-methods'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const netCash = d && roundMoney(d.cash.received - d.cash.refunded);
  const netCard = d && roundMoney(d.card.received - d.card.refunded);
  const row = (id: string, method: string, invoices: number, gross: number, refunds: number, net: string): ReportRow => ({
    id,
    searchBlob: method,
    cells: { method, invs: String(invoices), gross: f.num(gross), refunds: f.num(refunds), net },
  });
  return {
    ...base(w.paymentTitle, w.paymentSubtitle, false),
    kpis: [
      { label: w.netCash, value: f.opt(netCash, f.money), tone: 'emerald' },
      { label: w.netCard, value: f.opt(netCard, f.money), tone: 'slate' },
      { label: w.splitInvoices, value: d ? String(d.split.invoices) : w.dash, tone: 'slate' },
      { label: w.totalCollected, value: f.opt(d && roundMoney((netCash ?? 0) + (netCard ?? 0)), f.money), tone: 'emerald' },
    ],
    columns: [
      { key: 'method', label: w.method, align: 'start' },
      { key: 'invs', label: w.invoiceCount, align: 'center', mono: true },
      { key: 'gross', label: w.grossIn, align: 'end', mono: true },
      { key: 'refunds', label: w.refunds, align: 'end', mono: true },
      { key: 'net', label: w.net, align: 'end', mono: true },
    ],
    rows: d
      ? [
          row('pm-cash', w.cash, d.cash.invoices, d.cash.received, d.cash.refunded, f.num(netCash ?? 0)),
          row('pm-card', w.card, d.card.invoices, d.card.received, d.card.refunded, f.num(netCard ?? 0)),
          row('pm-split-note', w.splitNote, d.split.invoices, d.split.sales_total, d.split.returns_total, w.dash),
        ]
      : [],
  };
}

export function topItems(d: SalesReports['top-items'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const top = d?.rows[0];
  return {
    ...base(w.topTitle, w.topSubtitle, true),
    kpis: [
      { label: w.distinctSold, value: d ? String(d.row_count) : w.dash, tone: 'slate' },
      { label: w.netUnits, value: d ? String(d.totals.qty) : w.dash, tone: 'emerald' },
      { label: w.topProduct, value: top ? nameIn(f.lang, top).slice(0, 22) : w.dash, tone: 'emerald' },
      { label: w.netItemRevenue, value: f.opt(d?.totals.revenue, f.money), tone: 'slate' },
    ],
    columns: [
      { key: 'sku', label: w.sku, align: 'start', mono: true },
      { key: 'name', label: w.product, align: 'start' },
      { key: 'qty', label: w.netQty, align: 'center', mono: true },
      { key: 'revenue', label: w.netRevenue, align: 'end', mono: true },
      { key: 'profit', label: w.profit, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((it) => ({
      id: `top-${it.product_id}`,
      searchBlob: `${it.sku} ${it.name_ar} ${it.name_en}`,
      ...(it.profit === null ? {} : { tone: it.profit >= 0 ? ('positive' as const) : ('negative' as const) }),
      cells: { sku: it.sku, name: nameIn(f.lang, it), qty: String(it.qty), revenue: f.num(it.revenue), profit: f.opt(it.profit, f.num) },
    })),
  };
}

export function creditNotes(d: SalesReports['credit-notes'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.returnsTitle, w.returnsSubtitle, true),
    kpis: [
      { label: w.creditNotesCount, value: t ? String(t.count) : w.dash, tone: 'amber' },
      { label: w.returnsSubtotal, value: f.opt(t?.subtotal, f.money), tone: 'slate' },
      { label: w.returnedVat, value: f.opt(t?.vat, f.money), tone: 'slate' },
      { label: w.totalRefunded, value: f.opt(t?.total, f.money), tone: 'red' },
    ],
    columns: [
      { key: 'no', label: w.creditNoteNo, align: 'start', mono: true },
      { key: 'ref', label: w.originalInvoice, align: 'start', mono: true },
      { key: 'date', label: w.date, align: 'start', mono: true },
      { key: 'customer', label: w.customer, align: 'start' },
      { key: 'vat', label: w.vat, align: 'end', mono: true },
      { key: 'total', label: w.refundedTotal, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((inv) => ({
      id: `ret-${inv.id}`,
      searchBlob: `${inv.invoice_number} ${inv.related_invoice_number ?? ''} ${inv.customer_name}`,
      tone: 'warning',
      raw: { date: riyadhDateTime(inv.created_at) },
      cells: {
        no: inv.invoice_number,
        ref: inv.related_invoice_number || w.dash,
        date: formatDateTime(inv.created_at, f.lang),
        customer: inv.customer_name,
        vat: f.num(inv.vat_total),
        total: f.num(inv.grand_total),
      },
    })),
  };
}

export function returnedItems(d: SalesReports['returned-items'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.returnedTitle, w.returnedSubtitle, true),
    kpis: [
      { label: w.returnedSkus, value: d ? String(d.row_count) : w.dash, tone: 'amber' },
      { label: w.returnedUnits, value: t ? String(t.qty) : w.dash, tone: 'red' },
      { label: w.returnedValue, value: f.opt(t?.total, f.money), tone: 'red' },
      { label: w.creditNotes, value: t ? String(t.credit_notes) : w.dash, tone: 'slate' },
    ],
    columns: [
      { key: 'sku', label: w.sku, align: 'start', mono: true },
      { key: 'name', label: w.product, align: 'start' },
      { key: 'qty', label: w.returnedQty, align: 'center', mono: true },
      { key: 'total', label: w.refundValue, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((it) => ({
      id: `ret-it-${it.product_id}`,
      searchBlob: `${it.sku} ${it.name_ar} ${it.name_en}`,
      tone: 'warning',
      cells: { sku: it.sku, name: nameIn(f.lang, it), qty: String(it.qty), total: f.num(it.total) },
    })),
  };
}

export function customers(d: SalesReports['customers'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.customersTitle, w.customersSubtitle, true),
    kpis: [
      { label: w.registeredCustomers, value: t ? String(t.customers) : w.dash, tone: 'slate' },
      { label: w.registeredSales, value: f.opt(t?.registered_total, f.money), tone: 'emerald' },
      { label: w.allNetSales, value: f.opt(t?.all_total, f.money), tone: 'slate' },
      { label: w.avgInvoice, value: t ? f.money(t.sales_count > 0 ? t.all_total / t.sales_count : 0) : w.dash, tone: 'slate' },
    ],
    columns: [
      { key: 'name', label: w.customer, align: 'start' },
      { key: 'vat', label: w.vatNumber, align: 'start', mono: true },
      { key: 'phone', label: w.phone, align: 'start', mono: true },
      { key: 'count', label: w.invoiceCount, align: 'center', mono: true },
      { key: 'total', label: w.customerTotal, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((c) => ({
      id: `cust-${c.id}`,
      searchBlob: `${c.name_ar} ${c.name_en} ${c.vat_number} ${c.phone}`,
      cells: { name: nameIn(f.lang, c), vat: c.vat_number || w.dash, phone: c.phone || w.dash, count: String(c.invoices), total: f.num(c.total) },
    })),
  };
}

export function customerProfit(d: SalesReports['customer-profit'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  const top = d?.rows[0];
  return {
    ...base(w.customerProfitTitle, w.customerProfitSubtitle, true),
    kpis: [
      { label: w.activeCustomers, value: d ? String(d.row_count) : w.dash, tone: 'slate' },
      { label: w.totalNetSales, value: f.opt(t?.net_sales, f.money), tone: 'slate' },
      { label: w.totalCustomerProfit, value: f.opt(t?.profit, f.money), tone: 'emerald' },
      { label: w.topCustomer, value: top ? `${top.name.slice(0, 18)} (${f.opt(top.profit, f.num)})` : w.dash, tone: 'emerald' },
    ],
    columns: [
      { key: 'name', label: w.customer, align: 'start' },
      { key: 'count', label: w.invoices, align: 'center', mono: true },
      { key: 'netSales', label: w.netSales, align: 'end', mono: true },
      { key: 'cogs', label: w.cost, align: 'end', mono: true },
      { key: 'profit', label: w.profit, align: 'end', mono: true },
      { key: 'margin', label: w.margin, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((c) => ({
      id: c.customer_id !== null ? `c-${c.customer_id}` : `n-${c.name}`,
      searchBlob: c.name,
      ...(c.profit === null ? {} : { tone: c.profit >= 0 ? ('positive' as const) : ('negative' as const) }),
      cells: {
        name: c.name,
        count: String(c.invoices),
        netSales: f.num(c.net_sales),
        cogs: f.opt(c.cost, f.num),
        profit: f.opt(c.profit, f.num),
        margin: f.percent(c.profit, c.net_sales),
      },
    })),
    ...(t
      ? {
          totals: {
            name: w.totals,
            count: String(t.invoices),
            netSales: f.num(t.net_sales),
            cogs: f.opt(t.cost, f.num),
            profit: f.opt(t.profit, f.num),
            margin: f.percent(t.profit, t.net_sales),
          },
        }
      : {}),
  };
}

export function grossProfit(d: SalesReports['gross-profit'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.grossTitle, w.grossSubtitle, true),
    kpis: [
      { label: w.netSalesExclVat, value: f.opt(t?.net_sales, f.money), tone: 'slate' },
      { label: w.cogs, value: f.opt(t?.cost, f.money), tone: 'amber' },
      { label: w.grossProfit, value: f.opt(t?.profit, f.money), tone: (t?.profit ?? 0) >= 0 ? 'emerald' : 'red' },
      { label: w.grossMargin, value: t ? f.percent(t.profit, t.net_sales) : w.dash, tone: 'emerald' },
    ],
    columns: [
      { key: 'invNo', label: w.invoiceNo, align: 'start', mono: true },
      { key: 'date', label: w.date, align: 'start', mono: true },
      { key: 'customer', label: w.customer, align: 'start' },
      { key: 'revenue', label: w.invoiceRevenue, align: 'end', mono: true },
      { key: 'cogs', label: w.invoiceCogs, align: 'end', mono: true },
      { key: 'gp', label: w.grossProfit, align: 'end', mono: true },
      { key: 'margin', label: w.margin, align: 'end', mono: true },
    ],
    rows: (d?.rows ?? []).map((inv) => {
      const gp = inv.cost === null ? null : roundMoney(inv.revenue - inv.cost);
      const tone = inv.invoice_type_code === '381' ? ('warning' as const) : gp === null ? undefined : gp >= 0 ? ('positive' as const) : ('negative' as const);
      return {
        id: String(inv.id),
        searchBlob: `${inv.invoice_number} ${inv.customer_name}`,
        ...(tone ? { tone } : {}),
        raw: { date: riyadhDateTime(inv.created_at) },
        cells: {
          invNo: inv.invoice_number,
          date: formatDateTime(inv.created_at, f.lang),
          customer: inv.customer_name,
          revenue: f.num(inv.revenue),
          cogs: f.opt(inv.cost, f.num),
          gp: f.opt(gp, f.num),
          margin: f.percent(gp, Math.abs(inv.revenue)),
        },
      };
    }),
    ...(t
      ? {
          totals: {
            invNo: '',
            date: '',
            customer: w.periodTotals,
            revenue: f.num(t.net_sales),
            cogs: f.opt(t.cost, f.num),
            gp: f.opt(t.profit, f.num),
            margin: f.percent(t.profit, t.net_sales),
          },
        }
      : {}),
  };
}

export function slowMovers(d: SalesReports['slow-movers'] | undefined, f: Format): ReportDataset {
  const { w } = f;
  const t = d?.totals;
  return {
    ...base(w.slowTitle, w.slowSubtitle, true),
    kpis: [
      { label: w.slowCount, value: d ? String(d.row_count) : w.dash, tone: 'amber' },
      { label: w.zeroSale, value: t ? String(t.zero_sale) : w.dash, tone: 'red' },
      { label: w.tiedCapital, value: f.opt(t?.capital, f.money), tone: 'amber' },
      { label: w.stockShare, value: t && t.stock_value !== null ? f.percent(t.capital, t.stock_value) : w.dash, tone: 'slate' },
    ],
    columns: [
      { key: 'sku', label: w.sku, align: 'start', mono: true },
      { key: 'name', label: w.product, align: 'start' },
      { key: 'stock', label: w.stockQty, align: 'center', mono: true },
      { key: 'sold', label: w.soldQty, align: 'center', mono: true },
      { key: 'lastSale', label: w.lastSale, align: 'center', mono: true },
      { key: 'capital', label: w.tiedValue, align: 'end', mono: true },
      { key: 'status', label: w.status, align: 'end' },
    ],
    rows: (d?.rows ?? []).map((p) => ({
      id: `stg-${p.product_id}`,
      searchBlob: `${p.sku} ${p.name_ar} ${p.name_en}`,
      tone: p.sold === 0 ? 'negative' : 'warning',
      cells: {
        sku: p.sku,
        name: nameIn(f.lang, p),
        stock: String(p.stock_qty),
        sold: String(p.sold),
        lastSale: p.last_sale ?? w.neverSold,
        capital: f.opt(p.capital, f.num),
        status: p.sold === 0 ? w.zeroSales : w.slowMoving,
      },
    })),
    ...(t ? { totals: { sku: '', name: w.totalTied, stock: '', sold: '', lastSale: '', capital: f.opt(t.capital, f.num), status: '' } } : {}),
  };
}
