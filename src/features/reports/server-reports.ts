import type { ReportQuery } from '../../../shared/schemas/reports';
import type { Language, ServerReportName, ServerReports } from '../../../shared/types';
import type { ReportDataset, ReportId } from './dataset';
import { financialReportTables } from './financial-report-tables';
import { movementReportTables } from './movement-report-tables';
import { productionReportTables } from './production-report-tables';
import { purchaseReportTables } from './purchase-report-tables';
import { salesReportsMessages } from './sales-reports-messages';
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
} from './sales-report-tables';

/**
 * The reports screen's reports computed by the server over every document of
 * the period: sales and returns (R6.1b), purchases, suppliers and vouchers
 * (R6.1c), stock movements (R6.1d), the financial statements (R6.1e, owner
 * 2026-12-05) and the inventory and production reports (stage D, 2026-12-14):
 * every report of the screen but the three about the stock as it is now. Built here into the same tables the screen showed
 * when it computed them from the latest documents it holds.
 */

/** Each of these reports and the path the server computes it at. */
export const SERVER_REPORT_PATHS = {
  gross_profit: 'gross-profit',
  customer_profit: 'customer-profit',
  top_selling: 'top-items',
  stagnant_items: 'slow-movers',
  customers_summary: 'customers',
  daily_sales: 'daily-sales',
  payment_methods: 'payment-methods',
  sales_returns: 'credit-notes',
  returned_items: 'returned-items',
  vouchers: 'vouchers',
  revenues_expenses: 'revenues-expenses',
  operating_expenses: 'operating-expenses',
  suppliers_payables: 'supplier-payables',
  purchases_vat: 'purchases',
  purchases_by_supplier: 'purchases-by-supplier',
  item_operations: 'stock-movements',
  product_wastage: 'wastage',
  prepared_products: 'prepared-products',
  raw_consumption: 'raw-consumption',
  daily_production: 'daily-production',
  production_cost: 'production-cost',
  purchase_items: 'purchase-items',
  trial_balance: 'trial-balance',
  financial_position: 'financial-position',
  net_profit: 'net-profit',
  drawer_ops: 'cash-drawer',
  balance_sheet: 'balance-sheet',
} as const satisfies Partial<Record<ReportId, ServerReportName>>;

export type ServerReportId = keyof typeof SERVER_REPORT_PATHS;

export const isServerReport = (id: ReportId): id is ServerReportId => id in SERVER_REPORT_PATHS;

/** GET /api/v1/reports/<name> through the API client (the period, and one product where a report filters by it); null after a failure (already said). */
export type LoadReport = <K extends ServerReportName>(name: K, query: ReportQuery) => Promise<ServerReports[K] | null>;

/** A report with its figures, or without them yet (loading, failed). */
export type ServerReportView = { [K in ServerReportName]: { name: K; data: ServerReports[K] | undefined } }[ServerReportName];

/**
 * A report whose figures are not there yet (loading, failed). Past 25 names
 * TypeScript no longer checks a name union against the views case by case;
 * every name has a view whose figures may be missing, so this holds.
 */
export const emptyServerReport = (name: ServerReportName): ServerReportView => ({ name, data: undefined }) as ServerReportView;

/** Loads one report, keeping its name with its figures (one case per name keeps the types exact). */
export async function fetchServerReport(name: ServerReportName, period: ReportQuery, load: LoadReport): Promise<ServerReportView | null> {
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
    case 'purchases': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'purchases-by-supplier': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'supplier-payables': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'vouchers': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'operating-expenses': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'revenues-expenses': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'stock-movements': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'wastage': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'prepared-products': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'raw-consumption': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'daily-production': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'production-cost': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'purchase-items': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'trial-balance': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'financial-position': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'balance-sheet': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'net-profit': {
      const data = await load(name, period);
      return data && { name, data };
    }
    case 'cash-drawer': {
      const data = await load(name, period);
      return data && { name, data };
    }
  }
}

function build(view: ServerReportView, lang: Language): ReportDataset {
  const f = formatFor(lang);
  const p = purchaseReportTables(lang);
  const m = movementReportTables(lang);
  const fin = financialReportTables(lang);
  const prod = productionReportTables(lang);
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
    case 'purchases':
      return p.purchases(view.data);
    case 'purchases-by-supplier':
      return p.purchasesBySupplier(view.data);
    case 'supplier-payables':
      return p.supplierPayables(view.data);
    case 'vouchers':
      return p.vouchers(view.data);
    case 'operating-expenses':
      return p.operatingExpenses(view.data);
    case 'revenues-expenses':
      return p.revenuesExpenses(view.data);
    case 'stock-movements':
      return m.stockMovements(view.data);
    case 'wastage':
      return m.wastage(view.data);
    case 'prepared-products':
      return prod.preparedProducts(view.data);
    case 'raw-consumption':
      return prod.rawConsumption(view.data);
    case 'daily-production':
      return prod.dailyProduction(view.data);
    case 'production-cost':
      return prod.productionCost(view.data);
    case 'purchase-items':
      return prod.purchaseItems(view.data);
    case 'trial-balance':
      return fin.trialBalance(view.data);
    case 'financial-position':
      return fin.financialPosition(view.data);
    case 'balance-sheet':
      return fin.balanceSheet(view.data);
    case 'net-profit':
      return fin.netProfit(view.data);
    case 'cash-drawer':
      return fin.cashDrawer(view.data);
  }
}

/** Where the report stands: its figures came, are coming, failed, or the period is upside down. */
export type ServerReportState = 'ready' | 'loading' | 'failed' | 'bad-range';

/** The report as the screen shows it, with a line above the figures when they are not all there. */
export function serverReportDataset(view: ServerReportView, state: ServerReportState, lang: Language): ReportDataset {
  const dataset = build(view, lang);
  const w = salesReportsMessages[lang];
  if (state === 'loading') return { ...dataset, notice: { text: w.loading, tone: 'info' } };
  if (state === 'failed') return { ...dataset, notice: { text: w.failed, tone: 'warning' } };
  if (state === 'bad-range') return { ...dataset, notice: { text: w.badRange, tone: 'warning' } };
  const list = view.data && 'row_count' in view.data ? view.data : null;
  if (list && list.row_count > list.rows.length) return { ...dataset, notice: { text: w.partialRows(list.rows.length, list.row_count), tone: 'warning' } };
  return dataset;
}
