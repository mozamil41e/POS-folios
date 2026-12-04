import type { ReportPeriod } from '../../../shared/schemas/reports';
import type { Language, SalesReportName, SalesReports } from '../../../shared/types';
import type { ReportDataset, ReportId } from './dataset';
import {
  creditNotes,
  customerProfit,
  customers,
  dailySales,
  formatFor,
  grossProfit,
  paymentMethods,
  returnedItems,
  slowMovers,
  topItems,
  type Format,
} from './sales-report-tables';

/**
 * The reports screen's sales and returns reports, computed by the server
 * (R6.1b, owner 2026-12-05) over every document of the period, and built here
 * into the same tables the screen showed when it computed them from the
 * latest 100 invoices. A cost or profit the user may not see comes as null
 * and shows as a dash.
 */

/** Each of these reports and the path the server computes it at. */
export const SALES_REPORT_PATHS = {
  gross_profit: 'gross-profit',
  customer_profit: 'customer-profit',
  top_selling: 'top-items',
  stagnant_items: 'slow-movers',
  customers_summary: 'customers',
  daily_sales: 'daily-sales',
  payment_methods: 'payment-methods',
  sales_returns: 'credit-notes',
  returned_items: 'returned-items',
} as const satisfies Partial<Record<ReportId, SalesReportName>>;

export type SalesReportId = keyof typeof SALES_REPORT_PATHS;

export const isSalesReport = (id: ReportId): id is SalesReportId => id in SALES_REPORT_PATHS;

/** GET /api/v1/reports/<name> through the API client; null after a failure (already said). */
export type LoadReport = <K extends SalesReportName>(name: K, period: ReportPeriod) => Promise<SalesReports[K] | null>;

/** A report with its figures, or without them yet (loading, failed). */
export type SalesReportView = { [K in SalesReportName]: { name: K; data: SalesReports[K] | undefined } }[SalesReportName];

/** Loads one report, keeping its name with its figures. */
export async function fetchSalesReport(name: SalesReportName, period: ReportPeriod, load: LoadReport): Promise<SalesReportView | null> {
  switch (name) {
    case 'daily-sales': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'payment-methods': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'top-items': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'credit-notes': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'returned-items': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'customers': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'customer-profit': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'gross-profit': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'slow-movers': {
      const data = await load(name, period);
      return data && { name, data };
    }
  }
}

function build(view: SalesReportView, f: Format): ReportDataset {
  switch (view.name) {
    case 'daily-sales':
      return dailySales(view.data, f);
    case 'payment-methods':
      return paymentMethods(view.data, f);
    case 'top-items':
      return topItems(view.data, f);
    case 'credit-notes':
      return creditNotes(view.data, f);
    case 'returned-items':
      return returnedItems(view.data, f);
    case 'customers':
      return customers(view.data, f);
    case 'customer-profit':
      return customerProfit(view.data, f);
    case 'gross-profit':
      return grossProfit(view.data, f);
    case 'slow-movers':
      return slowMovers(view.data, f);
  }
}

/** Where the report stands: its figures came, are coming, failed, or the period is upside down. */
export type SalesReportState = 'ready' | 'loading' | 'failed' | 'bad-range';

/** The report as the screen shows it, with a line above the figures when they are not all there. */
export function salesReportDataset(view: SalesReportView, state: SalesReportState, lang: Language): ReportDataset {
  const f = formatFor(lang);
  const dataset = build(view, f);
  const { w } = f;
  if (state === 'loading') return { ...dataset, notice: { text: w.loading, tone: 'info' } };
  if (state === 'failed') return { ...dataset, notice: { text: w.failed, tone: 'warning' } };
  if (state === 'bad-range') return { ...dataset, notice: { text: w.badRange, tone: 'warning' } };
  const list = view.data && 'row_count' in view.data ? view.data : null;
  if (list && list.row_count > list.rows.length) return { ...dataset, notice: { text: w.partialRows(list.rows.length, list.row_count), tone: 'warning' } };
  return dataset;
}
