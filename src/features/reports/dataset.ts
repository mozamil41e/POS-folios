import { toCsv } from '../../../shared/csv';

/**
 * The shape every report of the reports screen takes (moved out of the
 * screen in R6.1b, 2026-12-05): the reports computed by the server are built
 * into it by the *-report-tables.ts files beside this one, the three about the
 * stock as it is now by stock-report-tables.ts (R6.3b). Words and formatting
 * only: the figures come in.
 */
export type ReportCategoryId =
  | 'financial'
  | 'expenses_revenues'
  | 'items'
  | 'customers_suppliers'
  | 'sales'
  | 'returns'
  | 'purchases'
  | 'inventory_production';

export type ReportId =
  // Financial (8)
  | 'trial_balance'
  | 'financial_position'
  | 'gross_profit'
  | 'net_profit'
  | 'customer_profit'
  | 'drawer_ops'
  | 'balance_sheet'
  | 'vouchers'
  // Expenses & Revenues (2)
  | 'revenues_expenses'
  | 'operating_expenses'
  // Items (7)
  | 'top_selling'
  | 'item_operations'
  | 'product_wastage'
  | 'expiring_products'
  | 'warehouse_stocktake'
  | 'stagnant_items'
  | 'low_stock'
  // Customers & Suppliers (2)
  | 'customers_summary'
  | 'suppliers_payables'
  // Sales (2)
  | 'daily_sales'
  | 'payment_methods'
  // Returns (2)
  | 'sales_returns'
  | 'returned_items'
  // Purchases (2)
  | 'purchases_vat'
  | 'purchases_by_supplier'
  // Inventory & production (5, stage D, 2026-12-14)
  | 'prepared_products'
  | 'raw_consumption'
  | 'daily_production'
  | 'production_cost'
  | 'purchase_items';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'start' | 'center' | 'end';
  mono?: boolean;
}

export interface ReportRow {
  id: string;
  cells: Record<string, string>;
  /**
   * What the CSV file gets instead of a cell the screen formats (R6.4): an
   * amount with its currency as a plain number, a date in the user's digits
   * as Riyadh's YYYY-MM-DD HH:mm, so the sheet can add and sort them.
   */
  raw?: Record<string, string>;
  searchBlob: string;
  voucherId?: number;
  tone?: 'positive' | 'negative' | 'warning';
}

export interface ReportKpi {
  label: string;
  value: string;
  tone?: 'emerald' | 'amber' | 'red' | 'slate';
}

export interface ReportDataset {
  title: string;
  subtitle: string;
  supportsDateFilter: boolean;
  supportsSearch: boolean;
  supportsVoucherCreate: boolean;
  supportsProductFilter?: boolean;
  supportsExpiryFilter?: boolean;
  supportsWastageCreate?: boolean;
  /** The stocktake's kind filter (stage D, 2026-12-14): all, stocked, raw or prepared; raw gives the raw materials report. */
  supportsKindFilter?: boolean;
  kpis: ReportKpi[];
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: Record<string, string>;
  /** The same for the totals row. */
  rawTotals?: Record<string, string>;
  /** A line above the figures: the report is loading, failed, or shows only part of its rows. */
  notice?: { text: string; tone: 'info' | 'warning' };
}

/**
 * A report as a CSV file (R6.4): its headings, the rows asked for (the ones
 * the search keeps), then its totals, each cell raw when the screen formats
 * it, through the shared writer (safe from formulas, SEC-13).
 */
export function datasetCsv(dataset: ReportDataset, rows: readonly ReportRow[]): string {
  const keys = dataset.columns.map((c) => c.key);
  const line = (cells: Record<string, string>, raw: Record<string, string> = {}) => keys.map((k) => raw[k] ?? cells[k] ?? '');
  return toCsv([
    dataset.columns.map((c) => c.label),
    ...rows.map((row) => line(row.cells, row.raw)),
    ...(dataset.totals ? [line(dataset.totals, dataset.rawTotals)] : []),
  ]);
}
