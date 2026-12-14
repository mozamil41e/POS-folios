import { riyadhDateTime } from '../../../shared/dates';
import type { Language, MovementReports, StockMovement } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { wasteReasonName } from '../../waste';
import type { ReportDataset } from './dataset';

/**
 * The stock movement reports (R6.1d, 2026-12-05): the server's figures in the
 * tables, indicators and totals the reports screen always showed, with their
 * words (the same as when the screen computed them). A figure not there yet
 * shows as a dash.
 */
const ar = {
  dash: '—',
  date: 'التاريخ',
  product: 'الصنف',
  sku: 'SKU',
  operationsTitle: 'تقرير عمليات صنف خلال فترة زمنية',
  operationsSubtitle: 'كشف تفصيلي لحركات الصنف (مبيعات، مشتريات، مرتجعات، تسويات) خلال الفترة المحددة',
  operationsCount: 'عدد العمليات',
  qtyIn: 'الوارد (+)',
  qtyOut: 'المنصرف (-)',
  netChange: 'صافي الحركة',
  operation: 'نوع العملية',
  delta: 'الكمية',
  balanceAfter: 'الرصيد بعد',
  reference: 'المرجع',
  notes: 'ملاحظات',
  types: {
    sale: 'بيع',
    purchase: 'توريد مشتريات',
    return: 'مرتجع',
    adjustment: 'تسوية / إهلاك',
    purchase_void: 'إلغاء مشتريات',
    production_out: 'استهلاك إنتاج',
    production_in: 'ناتج إنتاج',
    production_void: 'إلغاء إنتاج',
    waste: 'تالف',
  } satisfies Record<StockMovement['type'], string>,
  wastageTitle: 'تقرير إهلاك منتجات',
  wastageSubtitle: 'التالف بأسبابه وتسويات العجز، وقيمة الخسارة بتكلفة الصنف يوم التسجيل',
  wastageEntries: 'عمليات الإهلاك',
  wastedUnits: 'إجمالي الكميات المهلكة',
  costLoss: 'خسارة الإهلاك (بالتكلفة)',
  stockShare: 'نسبة من قيمة المخزون',
  refNo: 'المرجع',
  wastedQty: 'الكمية المهلكة',
  unitCost: 'تكلفة الوحدة',
  lossValue: 'قيمة الخسارة',
  reason: 'السبب',
  wastageNotes: 'ملاحظات',
  wastageTotals: 'إجمالي الإهلاك',
  reasonFigure: (count: number, loss: string | null) => (loss === null ? `${count} عملية` : `${count} عملية · ${loss}`),
};

const en: typeof ar = {
  dash: '—',
  date: 'Date',
  product: 'Product',
  sku: 'SKU',
  operationsTitle: 'Product Operations Report (Period)',
  operationsSubtitle: 'Detailed item card tracking sales, purchases, returns, and adjustments over a period',
  operationsCount: 'Operations Count',
  qtyIn: 'Qty In (+)',
  qtyOut: 'Qty Out (-)',
  netChange: 'Net Change',
  operation: 'Operation',
  delta: 'Delta',
  balanceAfter: 'Balance After',
  reference: 'Reference',
  notes: 'Notes',
  types: {
    sale: 'Sale',
    purchase: 'Purchase',
    return: 'Return',
    adjustment: 'Adjustment',
    purchase_void: 'Purchase voided',
    production_out: 'Used in production',
    production_in: 'Produced',
    production_void: 'Production voided',
    waste: 'Waste',
  },
  wastageTitle: 'Product Wastage & Write-Off Report',
  wastageSubtitle: 'Waste by reason and shortage adjustments, valued at the cost on the day recorded',
  wastageEntries: 'Wastage Entries',
  wastedUnits: 'Wasted Units',
  costLoss: 'Cost Loss Value',
  stockShare: '% of Inventory Cost',
  refNo: 'Ref #',
  wastedQty: 'Wasted Qty',
  unitCost: 'Unit Cost',
  lossValue: 'Cost Loss',
  reason: 'Reason',
  wastageNotes: 'Notes',
  wastageTotals: 'Wastage Totals',
  reasonFigure: (count, loss) => (loss === null ? `${count} entries` : `${count} entries · ${loss}`),
};

export const movementReportsMessages = { ar, en };

const roundQty = (value: number) => Math.round(value * 1000) / 1000;

export function movementReportTables(lang: Language) {
  const w = movementReportsMessages[lang];
  const money = (n: number) => formatMoney(n, lang);
  const num = (n: number) => n.toFixed(2);
  const opt = (n: number | null | undefined, as: (n: number) => string) => (n === null || n === undefined ? w.dash : as(n));
  const nameOf = (m: { name_ar: string; name_en: string; product_id: number }) => (lang === 'ar' ? m.name_ar : m.name_en || m.name_ar) || `#${m.product_id}`;

  return {
    stockMovements(d: MovementReports['stock-movements'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        title: w.operationsTitle,
        subtitle: w.operationsSubtitle,
        supportsDateFilter: true,
        supportsSearch: true,
        supportsVoucherCreate: false,
        supportsProductFilter: true,
        kpis: [
          { label: w.operationsCount, value: t ? String(t.count) : w.dash, tone: 'slate' },
          { label: w.qtyIn, value: t ? `+${t.qty_in}` : w.dash, tone: 'emerald' },
          { label: w.qtyOut, value: t ? `-${t.qty_out}` : w.dash, tone: 'amber' },
          { label: w.netChange, value: t ? String(roundQty(t.qty_in - t.qty_out)) : w.dash, tone: 'slate' },
        ],
        columns: [
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'type', label: w.operation, align: 'center' },
          { key: 'delta', label: w.delta, align: 'center', mono: true },
          { key: 'after', label: w.balanceAfter, align: 'center', mono: true },
          { key: 'ref', label: w.reference, align: 'start', mono: true },
          { key: 'notes', label: w.notes, align: 'end' },
        ],
        rows: (d?.rows ?? []).map((m) => ({
          id: `mv-${m.id}`,
          searchBlob: `${m.name_ar} ${m.name_en} ${m.sku} ${m.reference_no} ${m.notes}`,
          tone: m.qty_delta > 0 ? 'positive' : 'warning',
          raw: { date: riyadhDateTime(m.created_at) },
          cells: {
            date: formatDateTime(m.created_at, lang),
            product: nameOf(m),
            type: w.types[m.type],
            delta: m.qty_delta > 0 ? `+${m.qty_delta}` : String(m.qty_delta),
            after: String(m.balance_after),
            ref: m.reference_no,
            notes: m.notes || w.dash,
          },
        })),
      };
    },

    wastage(d: MovementReports['wastage'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        title: w.wastageTitle,
        subtitle: w.wastageSubtitle,
        supportsDateFilter: true,
        supportsSearch: true,
        supportsVoucherCreate: false,
        supportsWastageCreate: true,
        kpis: [
          { label: w.wastageEntries, value: d ? String(d.row_count) : w.dash, tone: 'slate' },
          { label: w.wastedUnits, value: t ? String(t.qty) : w.dash, tone: 'amber' },
          { label: w.costLoss, value: opt(t?.loss, money), tone: 'red' },
          {
            label: w.stockShare,
            value: t && t.loss !== null && t.stock_value !== null ? `${t.stock_value > 0 ? ((t.loss / t.stock_value) * 100).toFixed(2) : '0.00'}%` : w.dash,
            tone: 'amber',
          },
          // The loss per reason (stage C, 2026-12-14), the shortage adjustments last.
          ...(d?.by_reason ?? []).map((r) => ({
            label: wasteReasonName(r.reason, lang),
            value: w.reasonFigure(r.count, r.loss === null ? null : money(r.loss)),
            tone: 'slate' as const,
          })),
        ],
        columns: [
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'ref', label: w.refNo, align: 'start', mono: true },
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'qty', label: w.wastedQty, align: 'center', mono: true },
          { key: 'unitCost', label: w.unitCost, align: 'end', mono: true },
          { key: 'loss', label: w.lossValue, align: 'end', mono: true },
          { key: 'reason', label: w.reason, align: 'start' },
          { key: 'notes', label: w.wastageNotes, align: 'end' },
        ],
        rows: (d?.rows ?? []).map((m) => ({
          id: `wst-${m.id}`,
          searchBlob: `${m.name_ar} ${m.name_en} ${m.sku} ${m.reference_no} ${m.notes} ${wasteReasonName(m.reason, lang)}`,
          tone: 'negative',
          raw: { date: riyadhDateTime(m.created_at) },
          cells: {
            date: formatDateTime(m.created_at, lang),
            ref: m.reference_no,
            sku: m.sku || w.dash,
            product: nameOf(m),
            qty: String(m.qty),
            unitCost: opt(m.unit_cost, num),
            loss: opt(m.loss, num),
            reason: wasteReasonName(m.reason, lang),
            notes: m.notes || w.dash,
          },
        })),
        ...(t
          ? { totals: { date: '', ref: '', sku: '', product: w.wastageTotals, qty: String(t.qty), unitCost: '', loss: opt(t.loss, num), reason: '', notes: '' } }
          : {}),
      };
    },
  };
}
