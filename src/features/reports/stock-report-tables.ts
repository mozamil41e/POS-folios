import { holdsStock } from '../../../shared/constants';
import type { Language, Product } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import type { ReportDataset, ReportId } from './dataset';
import { productKindName } from './production-report-tables';
import { stockReportsMessages } from './stock-reports-messages';

/** The stocktake's kind filter (stage D, 2026-12-14): every product that holds stock, or one kind; raw gives the raw materials report. */
export type StockKindFilter = 'all' | 'stocked' | 'raw' | 'prepared';

export interface StockReportFilters {
  kind: StockKindFilter;
  /** The products nearing expiry: within this many days (3650 for every expiry). */
  expiryDays: number;
}

/**
 * The three reports about the stock as it is now (moved out of the reports
 * screen in R6.3b, 2026-12-15): the stocktake, the products nearing expiry and
 * the low stock. They read the products the workspace holds, all of them;
 * every other report comes from the server. Null for any other report.
 */
export function stockReportDataset(report: ReportId, products: Product[], filters: StockReportFilters, lang: Language): ReportDataset | null {
  const isAr = lang === 'ar';
  const w = stockReportsMessages[lang];
  const money = (n: number) => formatMoney(n, lang);
  const num = (n: number) => n.toFixed(2);

  switch (report) {
    case 'warehouse_stocktake': {
      // One kind when chosen (stage D): the figures are those of what is shown.
      const counted = products.filter((p) => holdsStock(p) && (filters.kind === 'all' || p.kind === filters.kind));
      const totalUnits = counted.reduce((s, p) => s + Math.max(0, p.stock_qty), 0);
      const shownCost = counted.reduce((s, p) => s + (p.cost_price ?? 0) * Math.max(0, p.stock_qty), 0);
      const shownRetail = counted.reduce((s, p) => s + p.sell_price * Math.max(0, p.stock_qty), 0);
      const expectedProfit = shownRetail - shownCost;
      return {
        title: w.stocktakeTitle,
        subtitle: w.stocktakeSubtitle,
        supportsDateFilter: false,
        supportsSearch: true,
        supportsVoucherCreate: false,
        supportsKindFilter: true,
        kpis: [
          { label: w.totalSkus, value: String(counted.length), tone: 'slate' },
          { label: w.totalUnits, value: String(totalUnits), tone: 'slate' },
          { label: w.stocktakeCostValue, value: money(shownCost), tone: 'emerald' },
          { label: w.projectedMargin, value: money(expectedProfit), tone: 'emerald' },
        ],
        columns: [
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'name', label: w.product, align: 'start' },
          { key: 'category', label: w.category, align: 'start' },
          { key: 'kind', label: w.kind, align: 'center' },
          { key: 'unit', label: w.unit, align: 'center' },
          { key: 'qty', label: w.bookQty, align: 'center', mono: true },
          { key: 'cost', label: w.cost, align: 'end', mono: true },
          { key: 'costVal', label: w.costValue, align: 'end', mono: true },
          { key: 'expiry', label: w.expiry, align: 'center', mono: true },
        ],
        rows: counted.map((p) => ({
          id: `inv-p-${p.id}`,
          searchBlob: `${p.sku} ${p.name_ar} ${p.name_en} ${p.category_ar}`,
          tone: p.stock_qty <= 0 ? 'negative' : p.stock_qty <= p.min_stock_alert ? 'warning' : 'positive',
          cells: {
            sku: p.sku,
            name: isAr ? p.name_ar : p.name_en,
            category: isAr ? p.category_ar : p.category_en,
            kind: productKindName(p.kind, lang),
            unit: isAr ? p.unit_ar : p.unit_en,
            qty: String(p.stock_qty),
            cost: num(p.cost_price ?? 0),
            costVal: num((p.cost_price ?? 0) * p.stock_qty),
            expiry: p.expiry_date || '—',
          },
        })),
        totals: {
          sku: '',
          name: w.stocktakeTotals,
          category: '',
          kind: '',
          unit: '',
          qty: String(totalUnits),
          cost: '',
          costVal: num(shownCost),
          expiry: '',
        },
      };
    }

    case 'expiring_products': {
      const nowMs = Date.now();
      const withExpiry = products
        .filter((p) => holdsStock(p) && Boolean(p.expiry_date))
        .map((p) => {
          const expMs = new Date(`${p.expiry_date}T00:00:00`).getTime();
          const daysLeft = Math.ceil((expMs - nowMs) / 86_400_000);
          return { p, daysLeft };
        })
        .filter((x) => x.daysLeft <= filters.expiryDays)
        .sort((a, b) => a.daysLeft - b.daysLeft);

      const expiredCount = withExpiry.filter((x) => x.daysLeft <= 0).length;
      const criticalCount = withExpiry.filter((x) => x.daysLeft > 0 && x.daysLeft <= 14).length;
      const atRiskValue = withExpiry.reduce((s, x) => s + x.p.stock_qty * (x.p.cost_price ?? 0), 0);

      return {
        title: w.expiringTitle,
        subtitle: w.expiringSubtitle,
        supportsDateFilter: false,
        supportsSearch: true,
        supportsVoucherCreate: false,
        supportsExpiryFilter: true,
        kpis: [
          { label: w.expiringCount, value: String(withExpiry.length), tone: 'amber' },
          { label: w.alreadyExpired, value: String(expiredCount), tone: expiredCount > 0 ? 'red' : 'slate' },
          { label: w.criticalCount, value: String(criticalCount), tone: 'amber' },
          { label: w.valueAtRisk, value: money(atRiskValue), tone: 'red' },
        ],
        columns: [
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'name', label: w.product, align: 'start' },
          { key: 'expiry', label: w.expiryDate, align: 'center', mono: true },
          { key: 'days', label: w.daysLeft, align: 'center', mono: true },
          { key: 'qty', label: w.stockQty, align: 'center', mono: true },
          { key: 'value', label: w.costAtRisk, align: 'end', mono: true },
          { key: 'status', label: w.status, align: 'end' },
        ],
        rows: withExpiry.map(({ p, daysLeft }) => ({
          id: `exp-${p.id}`,
          searchBlob: `${p.sku} ${p.name_ar} ${p.name_en} ${p.expiry_date ?? ''}`,
          tone: daysLeft <= 0 ? 'negative' : daysLeft <= 14 ? 'warning' : 'positive',
          cells: {
            sku: p.sku,
            name: isAr ? p.name_ar : p.name_en,
            expiry: p.expiry_date || '—',
            days: String(daysLeft),
            qty: String(p.stock_qty),
            value: num(p.stock_qty * (p.cost_price ?? 0)),
            status: daysLeft <= 0 ? w.expired : daysLeft <= 14 ? w.critical : w.expiringSoon,
          },
        })),
      };
    }

    case 'low_stock': {
      // The share is of the products that hold stock: a dish has none to run short of (owner, 2026-12-15).
      const stocked = products.filter(holdsStock);
      const lowItems = stocked.filter((p) => p.stock_qty <= p.min_stock_alert);
      const outCount = lowItems.filter((p) => p.stock_qty <= 0).length;
      const reorderCost = lowItems.reduce((s, p) => s + Math.max(0, p.min_stock_alert * 2 - p.stock_qty) * (p.cost_price ?? 0), 0);
      return {
        title: w.lowTitle,
        subtitle: w.lowSubtitle,
        supportsDateFilter: false,
        supportsSearch: true,
        supportsVoucherCreate: false,
        kpis: [
          { label: w.lowCount, value: String(lowItems.length), tone: 'amber' },
          { label: w.outCount, value: String(outCount), tone: 'red' },
          { label: w.restockCost, value: money(reorderCost), tone: 'slate' },
          { label: w.alertRatio, value: `${stocked.length > 0 ? ((lowItems.length / stocked.length) * 100).toFixed(1) : '0'}%`, tone: 'amber' },
        ],
        columns: [
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'name', label: w.product, align: 'start' },
          { key: 'kind', label: w.kind, align: 'center' },
          { key: 'unit', label: w.unit, align: 'center' },
          { key: 'stock', label: w.currentStock, align: 'center', mono: true },
          { key: 'min', label: w.minAlert, align: 'center', mono: true },
          { key: 'suggested', label: w.suggestedOrder, align: 'center', mono: true },
          { key: 'status', label: w.status, align: 'end' },
        ],
        rows: lowItems.map((p) => {
          const suggested = Math.max(1, p.min_stock_alert * 2 - p.stock_qty);
          return {
            id: `low-${p.id}`,
            searchBlob: `${p.sku} ${p.name_ar} ${p.name_en}`,
            tone: p.stock_qty <= 0 ? 'negative' : 'warning',
            cells: {
              sku: p.sku,
              name: isAr ? p.name_ar : p.name_en,
              kind: productKindName(p.kind, lang),
              unit: isAr ? p.unit_ar : p.unit_en,
              stock: String(p.stock_qty),
              min: String(p.min_stock_alert),
              suggested: String(suggested),
              status: p.stock_qty <= 0 ? w.outOfStock : w.lowStock,
            },
          };
        }),
      };
    }

    default:
      return null;
  }
}
