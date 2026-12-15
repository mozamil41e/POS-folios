import { Factory, FileSpreadsheet, Package, RotateCcw, ShoppingBag, TrendingUp, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { ReportCategoryId, ReportId } from './dataset';

export interface ReportGroup {
  id: ReportCategoryId;
  icon: LucideIcon;
  /** The round icon's colours, as whole class names (Tailwind finds only those). */
  iconBg: string;
  reports: ReportId[];
}

/**
 * The reports screen's directory (moved out of the screen in R6.3b,
 * 2026-12-15): its groups and their reports in the order shown. Their names
 * are in reportsMessages[lang].groups and .reports.
 */
export const REPORT_GROUPS: readonly ReportGroup[] = [
  {
    id: 'financial',
    icon: TrendingUp,
    iconBg: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400',
    reports: ['trial_balance', 'financial_position', 'gross_profit', 'net_profit', 'customer_profit', 'drawer_ops', 'balance_sheet', 'vouchers'],
  },
  {
    id: 'expenses_revenues',
    icon: Wallet,
    iconBg: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400',
    reports: ['revenues_expenses', 'operating_expenses'],
  },
  {
    id: 'items',
    icon: Package,
    iconBg: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400',
    reports: ['top_selling', 'item_operations', 'product_wastage', 'expiring_products', 'warehouse_stocktake', 'stagnant_items', 'low_stock'],
  },
  {
    id: 'customers_suppliers',
    icon: Users,
    iconBg: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400',
    reports: ['customers_summary', 'suppliers_payables'],
  },
  {
    id: 'sales',
    icon: FileSpreadsheet,
    iconBg: 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400',
    reports: ['daily_sales', 'payment_methods'],
  },
  {
    id: 'returns',
    icon: RotateCcw,
    iconBg: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400',
    reports: ['sales_returns', 'returned_items'],
  },
  {
    id: 'purchases',
    icon: ShoppingBag,
    iconBg: 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-400',
    reports: ['purchases_vat', 'purchases_by_supplier'],
  },
  {
    // The restaurant manager's reports (stage D, 2026-12-14); the raw
    // materials report is the stocktake's kind filter.
    id: 'inventory_production',
    icon: Factory,
    iconBg: 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-400',
    reports: ['prepared_products', 'raw_consumption', 'daily_production', 'production_cost', 'purchase_items'],
  },
];

/**
 * The groups open when the screen opens: none (owner, 2026-12-15; until then
 * the financial, items and inventory & production groups opened by
 * themselves). A group opens when it is tapped.
 */
export const OPEN_FROM_START: Record<ReportCategoryId, boolean> = {
  financial: false,
  expenses_revenues: false,
  items: false,
  customers_suppliers: false,
  sales: false,
  returns: false,
  purchases: false,
  inventory_production: false,
};
