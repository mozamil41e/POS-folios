import { DOCUMENT_TYPES, VOUCHER_TYPES } from '../../../../shared/constants.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import { REPORT_ROW_LIMIT, type ReportPeriod } from '../../../../shared/schemas/reports.ts';
import type { PurchaseReportName, PurchaseReports, RevenueExpenseRow, VoucherChannel, VoucherType } from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { bounds, capped } from './period.ts';
import { reports } from './repository.ts';

/**
 * The reports screen's purchases, suppliers and vouchers reports (R6.1c,
 * owner 2026-12-05), computed from every document of the period instead of
 * the latest 100 purchases and 300 vouchers the screens load. A purchase
 * counts on the Riyadh day it was received, a voucher on its date; a void
 * voucher is listed but counts nowhere. Money is rounded once, here.
 */

const SALE = DOCUMENT_TYPES.SALES_INVOICE;
const CREDIT = DOCUMENT_TYPES.CREDIT_NOTE;

/** Stored codes are always valid (CHECK constraints); the fallbacks only satisfy the types. */
const voucherType = (value: string): VoucherType => (value === VOUCHER_TYPES.RECEIPT ? 'receipt' : 'payment');
const channel = (value: string): VoucherChannel => (value === 'bank' ? 'bank' : 'cash');
const status = (value: string): 'active' | 'void' => (value === 'void' ? 'void' : 'active');

/** The period's purchases summed per supplier, and over all of them. */
async function purchaseTotals(from: string, to: string) {
  const groups = await reports.purchasesBySupplier(kysely, from, to);
  return {
    groups,
    count: groups.reduce((n, g) => n + g.count, 0),
    net: sumMoney(groups.map((g) => g.net)),
    vat: sumMoney(groups.map((g) => g.vat)),
    total: sumMoney(groups.map((g) => g.total)),
    paid: sumMoney(groups.map((g) => g.paid)),
  };
}

/** Active vouchers summed per type (and channel); every voucher counted. */
async function voucherTotals(from: string, to: string) {
  const sums = await reports.voucherSums(kysely, from, to);
  const active = sums.filter((s) => s.status === 'active');
  const of = (type: string, ch?: string) => sumMoney(active.filter((s) => s.type === type && (ch === undefined || s.channel === ch)).map((s) => s.amount));
  const count = (type: string) => active.filter((s) => s.type === type).reduce((n, s) => n + s.count, 0);
  return {
    receipts: of(VOUCHER_TYPES.RECEIPT),
    payments: of(VOUCHER_TYPES.PAYMENT),
    paymentsCash: of(VOUCHER_TYPES.PAYMENT, 'cash'),
    paymentsBank: of(VOUCHER_TYPES.PAYMENT, 'bank'),
    receiptCount: count(VOUCHER_TYPES.RECEIPT),
    paymentCount: count(VOUCHER_TYPES.PAYMENT),
    all: sums.reduce((n, s) => n + s.count, 0),
  };
}

async function purchases(period: ReportPeriod): Promise<PurchaseReports['purchases']> {
  const { from, to } = bounds(period);
  const [docs, t] = await Promise.all([reports.purchaseDocuments(kysely, from, to, REPORT_ROW_LIMIT), purchaseTotals(from, to)]);
  return {
    rows: docs.map(({ paid_amount: paid, ...p }) => ({ ...p, due: roundMoney(Math.max(0, p.grand_total - paid)) })),
    row_count: t.count,
    totals: { count: t.count, subtotal: t.net, vat: t.vat, total: t.total, paid: t.paid, due: roundMoney(t.total - t.paid) },
  };
}

async function purchasesBySupplier(period: ReportPeriod): Promise<PurchaseReports['purchases-by-supplier']> {
  const { from, to } = bounds(period);
  const t = await purchaseTotals(from, to);
  const rows = t.groups
    .map((g) => ({
      supplier_id: g.supplier_id,
      name: g.name,
      invoices: g.count,
      subtotal: roundMoney(g.net),
      vat: roundMoney(g.vat),
      total: roundMoney(g.total),
      due: roundMoney(Math.max(0, g.total - g.paid)),
    }))
    .sort((a, b) => b.total - a.total || a.supplier_id - b.supplier_id);
  return { ...capped(rows), totals: { total: t.total, paid: t.paid, due: roundMoney(t.total - t.paid) } };
}

async function supplierPayables(period: ReportPeriod): Promise<PurchaseReports['supplier-payables']> {
  const { from, to } = bounds(period);
  const [suppliers, t] = await Promise.all([reports.suppliers(kysely), purchaseTotals(from, to)]);
  const bought = new Map(t.groups.map((g) => [g.supplier_id, g]));
  const rows = suppliers.map((s) => {
    const g = bought.get(s.id);
    const total = roundMoney(g?.total ?? 0);
    const paid = roundMoney(g?.paid ?? 0);
    // What is left on the period's purchases (owner 2026-12-05: as the screen counted it).
    return { ...s, invoices: g?.count ?? 0, total, paid, due: roundMoney(total - paid) };
  });
  return {
    ...capped(rows),
    totals: { suppliers: suppliers.length, invoices: t.count, total: t.total, paid: t.paid, due: roundMoney(t.total - t.paid) },
  };
}

async function vouchers(period: ReportPeriod): Promise<PurchaseReports['vouchers']> {
  const { from, to } = bounds(period);
  const [docs, t] = await Promise.all([reports.voucherDocuments(kysely, from, to, {}, REPORT_ROW_LIMIT), voucherTotals(from, to)]);
  return {
    rows: docs.map((v) => ({ ...v, voucher_type: voucherType(v.voucher_type), payment_channel: channel(v.payment_channel), status: status(v.status) })),
    row_count: t.all,
    totals: { receipts: t.receipts, payments: t.payments, active: t.receiptCount + t.paymentCount },
  };
}

async function operatingExpenses(period: ReportPeriod): Promise<PurchaseReports['operating-expenses']> {
  const { from, to } = bounds(period);
  const [docs, t] = await Promise.all([
    reports.voucherDocuments(kysely, from, to, { type: VOUCHER_TYPES.PAYMENT, activeOnly: true }, REPORT_ROW_LIMIT),
    voucherTotals(from, to),
  ]);
  return {
    rows: docs.map(({ voucher_type: _type, status: _status, void_reason: _reason, ...v }) => ({ ...v, payment_channel: channel(v.payment_channel) })),
    row_count: t.paymentCount,
    totals: { total: t.payments, cash: t.paymentsCash, bank: t.paymentsBank },
  };
}

/** Same day: sales first, then returns, receipts, purchases, payments (as the screen listed them). */
const KIND_ORDER: Record<RevenueExpenseRow['kind'], number> = { sale: 0, credit_note: 1, receipt: 2, purchase: 3, payment: 4 };

async function revenuesExpenses(period: ReportPeriod): Promise<PurchaseReports['revenues-expenses']> {
  const { from, to } = bounds(period);
  // Each source's latest REPORT_ROW_LIMIT hold the latest REPORT_ROW_LIMIT of all of them.
  const [invoiceDays, invoices, receiptDocs, purchaseDocs, paymentDocs, p, v] = await Promise.all([
    reports.invoiceDays(kysely, from, to),
    reports.documents(kysely, from, to, null, REPORT_ROW_LIMIT),
    reports.voucherDocuments(kysely, from, to, { type: VOUCHER_TYPES.RECEIPT, activeOnly: true }, REPORT_ROW_LIMIT),
    reports.purchaseDocuments(kysely, from, to, REPORT_ROW_LIMIT),
    reports.voucherDocuments(kysely, from, to, { type: VOUCHER_TYPES.PAYMENT, activeOnly: true }, REPORT_ROW_LIMIT),
    purchaseTotals(from, to),
    voucherTotals(from, to),
  ]);
  const rows: RevenueExpenseRow[] = [
    ...invoices.map((i) => ({
      kind: i.invoice_type_code === CREDIT ? ('credit_note' as const) : ('sale' as const),
      id: i.id,
      date: i.business_date,
      reference: i.invoice_number,
      party: i.customer_name,
      category: '',
      // A credit note takes its revenue back (owner's option a, 2026-12-05): the lines add up to the total.
      amount: i.invoice_type_code === CREDIT ? -i.subtotal : i.subtotal,
    })),
    ...receiptDocs.map((r) => ({ kind: 'receipt' as const, id: r.id, date: r.voucher_date, reference: r.voucher_number, party: r.party_name, category: r.category, amount: r.amount })),
    ...purchaseDocs.map((d) => ({ kind: 'purchase' as const, id: d.id, date: d.business_date, reference: d.purchase_number, party: d.supplier_name, category: '', amount: d.subtotal })),
    ...paymentDocs.map((d) => ({ kind: 'payment' as const, id: d.id, date: d.voucher_date, reference: d.voucher_number, party: d.party_name, category: d.category, amount: d.amount })),
  ].sort((a, b) => b.date.localeCompare(a.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.id - a.id);
  const invoicesOf = (type: string) => invoiceDays.filter((d) => d.type === type);
  const net = (type: string) => sumMoney(invoicesOf(type).map((d) => d.net));
  const count = (type: string) => invoicesOf(type).reduce((n, d) => n + d.count, 0);
  return {
    rows: rows.slice(0, REPORT_ROW_LIMIT),
    row_count: count(SALE) + count(CREDIT) + v.receiptCount + p.count + v.paymentCount,
    totals: {
      revenue: roundMoney(net(SALE) - net(CREDIT) + v.receipts),
      expense: roundMoney(p.net + v.payments),
    },
  };
}

/** Each report by the name in its path (GET /api/v1/reports/<name>); none of them shows costs. */
export const purchaseReports: { [K in PurchaseReportName]: (period: ReportPeriod) => Promise<PurchaseReports[K]> } = {
  purchases,
  'purchases-by-supplier': purchasesBySupplier,
  'supplier-payables': supplierPayables,
  vouchers,
  'operating-expenses': operatingExpenses,
  'revenues-expenses': revenuesExpenses,
};

/** The paths, in the screen's order. */
export const PURCHASE_REPORT_NAMES: readonly PurchaseReportName[] = [
  'revenues-expenses',
  'operating-expenses',
  'vouchers',
  'supplier-payables',
  'purchases',
  'purchases-by-supplier',
];
