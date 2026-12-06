import { DOCUMENT_TYPES, VOUCHER_TYPES } from '../../../../shared/constants.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import type { ReportRange } from '../../../../shared/schemas/reports.ts';
import type { SalesSummary } from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { reports, type InvoiceDayRow } from './repository.ts';

/** How many best sellers the summary lists. */
export const TOP_ITEMS = 10;

const roundQty = (value: number) => Math.round(value * 1000) / 1000;

function totalsOf(rows: readonly InvoiceDayRow[]) {
  return {
    count: rows.reduce((n, r) => n + r.count, 0),
    total: sumMoney(rows.map((r) => r.total)),
    discount: sumMoney(rows.map((r) => r.discount)),
    vat: sumMoney(rows.map((r) => r.vat)),
    net: sumMoney(rows.map((r) => r.net)),
    cash: sumMoney(rows.map((r) => r.cash)),
    card: sumMoney(rows.map((r) => r.card)),
  };
}

/**
 * The sales summary of a period (R6.1, first step, 2026-12-01). Every figure
 * comes from the database's sums over every document of the period (a credit
 * note counts on the day it is issued, owner's option a, R3.3); money is
 * rounded once, here, with the shared helpers. `withCost`: the user may see
 * costs (canViewCost); without it the profit is left out.
 */
export async function salesSummary(range: ReportRange, withCost: boolean): Promise<SalesSummary> {
  const { from, to } = range;
  const [days, hours, costs, topItems, purchases, vouchers] = await Promise.all([
    reports.invoiceDays(kysely, from, to),
    reports.invoiceHours(kysely, from, to),
    withCost ? reports.costs(kysely, from, to) : Promise.resolve(new Map<string, number>()),
    reports.topItems(kysely, from, to, TOP_ITEMS),
    reports.purchases(kysely, from, to),
    reports.vouchers(kysely, from, to),
  ]);

  const sales = totalsOf(days.filter((r) => r.type === DOCUMENT_TYPES.SALES_INVOICE));
  const returns = totalsOf(days.filter((r) => r.type === DOCUMENT_TYPES.CREDIT_NOTE));
  const afterReturns = {
    total: roundMoney(sales.total - returns.total),
    vat: roundMoney(sales.vat - returns.vat),
    net: roundMoney(sales.net - returns.net),
  };
  const purchaseVat = roundMoney(purchases.vat);

  const byDay = new Map<string, { invoices: number; sales: number; returns: number }>();
  for (const row of days) {
    const day = byDay.get(row.date) ?? { invoices: 0, sales: 0, returns: 0 };
    if (row.type === DOCUMENT_TYPES.SALES_INVOICE) {
      day.invoices += row.count;
      day.sales = roundMoney(day.sales + row.total);
    } else if (row.type === DOCUMENT_TYPES.CREDIT_NOTE) {
      day.returns = roundMoney(day.returns + row.total);
    }
    byDay.set(row.date, day);
  }

  const cost = roundMoney((costs.get(DOCUMENT_TYPES.SALES_INVOICE) ?? 0) - (costs.get(DOCUMENT_TYPES.CREDIT_NOTE) ?? 0));

  return {
    from,
    to,
    sales: { count: sales.count, total: sales.total, discount: sales.discount, vat: sales.vat, net: sales.net },
    returns: { count: returns.count, total: returns.total, vat: returns.vat, net: returns.net },
    after_returns: afterReturns,
    payments: { cash: roundMoney(sales.cash - returns.cash), card: roundMoney(sales.card - returns.card) },
    ...(withCost ? { profit: { cost, gross_profit: roundMoney(afterReturns.net - cost) } } : {}),
    purchases: {
      count: purchases.count,
      net: roundMoney(purchases.net),
      vat: purchaseVat,
      total: roundMoney(purchases.total),
      unpaid: roundMoney(purchases.unpaid),
    },
    vouchers: {
      receipts: roundMoney(vouchers.get(VOUCHER_TYPES.RECEIPT) ?? 0),
      payments: roundMoney(vouchers.get(VOUCHER_TYPES.PAYMENT) ?? 0),
    },
    vat_due: roundMoney(afterReturns.vat - purchaseVat),
    top_items: topItems.map((item) => ({ ...item, qty: roundQty(item.qty), total: roundMoney(item.total) })),
    days: [...byDay.entries()].map(([date, d]) => ({ date, invoices: d.invoices, sales: d.sales, returns: d.returns, net: roundMoney(d.sales - d.returns) })),
    hours: hours.map((h) => ({ hour: h.hour, invoices: h.count, sales: roundMoney(h.total) })),
  };
}
