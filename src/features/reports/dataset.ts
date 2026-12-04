/**
 * The shape every report of the reports screen takes (moved out of
 * src/components/ReportsCenterView.tsx in R6.1b, 2026-12-05): the reports
 * computed by the server are built into it by src/features/reports/sales-reports.ts,
 * the others still in the screen. Words and formatting only: the figures come in.
 */
export type ReportCategoryId =
  | 'financial'
  | 'expenses_revenues'
  | 'items'
  | 'customers_suppliers'
  | 'sales'
  | 'returns'
  | 'purchases';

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
  | 'purchases_by_supplier';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'start' | 'center' | 'end';
  mono?: boolean;
}

export interface ReportRow {
  id: string;
  cells: Record<string, string>;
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
  kpis: ReportKpi[];
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: Record<string, string>;
  /** A line above the figures: the report is loading, failed, or shows only part of its rows. */
  notice?: { text: string; tone: 'info' | 'warning' };
}
