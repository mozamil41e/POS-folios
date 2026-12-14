import type { Language, ProductKind, ProductionReports } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { inventoryMessages } from '../inventory/messages';
import type { ReportDataset } from './dataset';

/**
 * The inventory and production reports (owner, 2026-12-14, the restaurant
 * manager's spec, stage D): the server's figures in the reports screen's
 * tables. Quantities are in each product's base unit, so the tables add up
 * no quantity across products; a figure not there yet, or a cost this user
 * may not see, shows as a dash.
 */
const ar = {
  dash: '—',
  sku: 'SKU',
  product: 'الصنف',
  unit: 'الوحدة',
  kind: 'النوع',
  date: 'التاريخ',
  totals: 'الإجمالي',
  // prepared products (decision D2a)
  preparedTitle: 'تقرير المنتجات المحضّرة',
  preparedSubtitle: 'رصيد كل منتج محضّر أول الفترة وآخرها، وما أُنتج منه وبيع وتلف واستُخدم خلال الفترة',
  preparedCount: 'المنتجات المحضّرة',
  producedCount: 'أُنتج منها في الفترة',
  outCount: 'نفد رصيدها آخر الفترة',
  wastedCount: 'سُجّل منها تالف',
  opening: 'أول الفترة',
  produced: 'المُنتَج (+)',
  sold: 'المبيع (-)',
  wasted: 'التالف (-)',
  used: 'المستخدم في الإنتاج (-)',
  other: 'تسويات (±)',
  closing: 'المتبقي آخر الفترة',
  // raw materials used
  consumptionTitle: 'تقرير استهلاك المواد الخام',
  consumptionSubtitle: 'ما أخذته دفعات الإنتاج من كل مادة خلال الفترة، بعد ما أعادته الدفعات الملغاة، بتكلفتها يوم الإنتاج',
  materials: 'المواد المستهلكة',
  consumptionCost: 'تكلفة الاستهلاك',
  topMaterial: 'الأعلى تكلفة',
  returnedCount: 'مواد أعادتها دفعات ملغاة',
  takenQty: 'المأخوذ للإنتاج',
  returnedQty: 'المُعاد من دفعات ملغاة',
  netQty: 'صافي الاستهلاك',
  cost: 'التكلفة',
  // daily production
  dailyTitle: 'تقرير الإنتاج اليومي',
  dailySubtitle: 'دفعات الإنتاج لكل يوم ولكل منتج، دون الدفعات الملغاة',
  batchCount: 'عدد الدفعات',
  dayCount: 'أيام الإنتاج',
  productionCost: 'تكلفة الإنتاج',
  dayAverage: 'متوسط تكلفة اليوم',
  batches: 'الدفعات',
  madeQty: 'الكمية المنتجة',
  // production cost (decision D3a)
  costTitle: 'تقرير تكلفة الإنتاج',
  costSubtitle: 'تكلفة وحدة كل دفعة يوم إنتاجها، مقارنة بتكلفتها لو أُنتجت اليوم بالوصفة الحالية وتكاليف موادها اليوم',
  estimateCost: 'التكلفة بتقدير الوصفة اليوم',
  difference: 'الفرق عن التقدير',
  batchNumber: 'رقم الدفعة',
  qty: 'الكمية',
  unitCost: 'تكلفة الوحدة',
  totalCost: 'إجمالي التكلفة',
  estimateUnit: 'تقدير الوصفة للوحدة',
  differenceUnit: 'الفرق للوحدة',
  differencePct: 'الفرق %',
  // purchase items (decision D1a)
  itemsTitle: 'تقرير أصناف المشتريات',
  itemsSubtitle: 'كل سطر في فواتير المشتريات بوحدة المورد وكميته وسعره، وما دخل المخزون بالوحدة الأساسية وتكلفة وحدتها قبل الضريبة',
  lineCount: 'عدد السطور',
  beforeVat: 'قبل الضريبة',
  vat: 'الضريبة',
  total: 'الإجمالي شامل الضريبة',
  poNumber: 'رقم الفاتورة',
  supplier: 'المورد',
  supplierQty: 'الكمية بوحدة المورد',
  unitPrice: 'سعر وحدة المورد',
  baseQty: 'الداخل للمخزون',
  baseCost: 'تكلفة الوحدة الأساسية',
  lineTotal: 'الإجمالي',
};

const en: typeof ar = {
  dash: '—',
  sku: 'SKU',
  product: 'Product',
  unit: 'Unit',
  kind: 'Kind',
  date: 'Date',
  totals: 'Totals',
  preparedTitle: 'Prepared Products Report',
  preparedSubtitle: 'Each prepared product at the start and the end of the period, and what was made, sold, wasted and used of it in between',
  preparedCount: 'Prepared products',
  producedCount: 'Made in the period',
  outCount: 'None left at the end',
  wastedCount: 'With waste',
  opening: 'Opening',
  produced: 'Made (+)',
  sold: 'Sold (-)',
  wasted: 'Wasted (-)',
  used: 'Used in production (-)',
  other: 'Adjustments (±)',
  closing: 'Left at the end',
  consumptionTitle: 'Raw Materials Used Report',
  consumptionSubtitle: 'What production batches took of each material in the period, less what voided batches gave back, at its cost on the day',
  materials: 'Materials used',
  consumptionCost: 'Cost of what was used',
  topMaterial: 'Highest cost',
  returnedCount: 'Given back by voided batches',
  takenQty: 'Taken',
  returnedQty: 'Given back',
  netQty: 'Net used',
  cost: 'Cost',
  dailyTitle: 'Daily Production Report',
  dailySubtitle: 'Production batches per day and product, voided batches left out',
  batchCount: 'Batches',
  dayCount: 'Production days',
  productionCost: 'Production cost',
  dayAverage: 'Average cost a day',
  batches: 'Batches',
  madeQty: 'Made',
  costTitle: 'Production Cost Report',
  costSubtitle: "Each batch's cost per unit on the day it was made, beside what it would cost today with the current recipe and today's costs",
  estimateCost: "Recipe's estimate today",
  difference: 'Difference from the estimate',
  batchNumber: 'Batch #',
  qty: 'Qty',
  unitCost: 'Unit cost',
  totalCost: 'Total cost',
  estimateUnit: "Recipe's estimate a unit",
  differenceUnit: 'Difference a unit',
  differencePct: 'Difference %',
  itemsTitle: 'Purchased Items Report',
  itemsSubtitle: "Every purchase line in the supplier's unit, quantity and price, and what entered stock in the base unit at its cost before VAT",
  lineCount: 'Lines',
  beforeVat: 'Before VAT',
  vat: 'VAT',
  total: 'Total with VAT',
  poNumber: 'Invoice #',
  supplier: 'Supplier',
  supplierQty: "Supplier's quantity",
  unitPrice: "Supplier's unit price",
  baseQty: 'Into stock',
  baseCost: 'Base unit cost',
  lineTotal: 'Total',
};

export const productionReportsMessages = { ar, en };

/** A product kind's name, as the inventory screen says it. */
export function productKindName(kind: ProductKind, lang: Language): string {
  const w = inventoryMessages[lang];
  const names: Record<ProductKind, string> = { stocked: w.kindStocked, raw: w.kindRaw, prepared: w.kindPrepared, dish: w.kindDish };
  return names[kind];
}

/** A quantity as the screens write it: up to 3 decimals. */
const qtyText = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });

/** A cost per base unit: up to 6 decimals (0.021974 a gram, 3.395 a skewer). */
const costText = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false });

export function productionReportTables(lang: Language) {
  const w = productionReportsMessages[lang];
  const money = (n: number) => formatMoney(n, lang);
  const num = (n: number) => n.toFixed(2);
  const opt = (n: number | null | undefined, as: (n: number) => string) => (n === null || n === undefined ? w.dash : as(n));
  const count = (n: number | undefined) => (n === undefined ? w.dash : String(n));
  const nameOf = (r: { name_ar: string; name_en: string; product_id: number }) => (lang === 'ar' ? r.name_ar : r.name_en || r.name_ar) || `#${r.product_id}`;
  const unitOf = (r: { unit_ar: string; unit_en: string }) => (lang === 'ar' ? r.unit_ar : r.unit_en || r.unit_ar);
  const signed = (n: number) => (n > 0 ? `+${qtyText(n)}` : qtyText(n));
  const base = (title: string, subtitle: string) => ({ title, subtitle, supportsDateFilter: true, supportsSearch: true, supportsVoucherCreate: false });

  return {
    preparedProducts(d: ProductionReports['prepared-products'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.preparedTitle, w.preparedSubtitle),
        kpis: [
          { label: w.preparedCount, value: count(t?.products), tone: 'slate' },
          { label: w.producedCount, value: count(t?.produced), tone: 'emerald' },
          { label: w.outCount, value: count(t?.out_of_stock), tone: (t?.out_of_stock ?? 0) > 0 ? 'red' : 'slate' },
          { label: w.wastedCount, value: count(t?.wasted), tone: 'amber' },
        ],
        columns: [
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'unit', label: w.unit, align: 'center' },
          { key: 'opening', label: w.opening, align: 'center', mono: true },
          { key: 'produced', label: w.produced, align: 'center', mono: true },
          { key: 'sold', label: w.sold, align: 'center', mono: true },
          { key: 'wasted', label: w.wasted, align: 'center', mono: true },
          { key: 'used', label: w.used, align: 'center', mono: true },
          { key: 'other', label: w.other, align: 'center', mono: true },
          { key: 'closing', label: w.closing, align: 'center', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => ({
          id: `prep-${r.product_id}`,
          searchBlob: `${r.sku} ${r.name_ar} ${r.name_en}`,
          tone: r.closing <= 0 ? 'negative' : 'positive',
          cells: {
            sku: r.sku,
            product: nameOf(r),
            unit: unitOf(r),
            opening: qtyText(r.opening),
            produced: qtyText(r.produced),
            sold: qtyText(r.sold),
            wasted: qtyText(r.wasted),
            used: qtyText(r.used),
            other: signed(r.other),
            closing: qtyText(r.closing),
          },
        })),
      };
    },

    rawConsumption(d: ProductionReports['raw-consumption'] | undefined): ReportDataset {
      const t = d?.totals;
      const top = d?.rows[0];
      return {
        ...base(w.consumptionTitle, w.consumptionSubtitle),
        kpis: [
          { label: w.materials, value: count(t?.products), tone: 'slate' },
          { label: w.consumptionCost, value: opt(t?.cost, money), tone: 'red' },
          { label: w.topMaterial, value: top && top.cost !== null ? nameOf(top) : w.dash, tone: 'amber' },
          { label: w.returnedCount, value: d ? String(d.rows.filter((r) => r.returned > 0).length) : w.dash, tone: 'slate' },
        ],
        columns: [
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'kind', label: w.kind, align: 'center' },
          { key: 'unit', label: w.unit, align: 'center' },
          { key: 'used', label: w.takenQty, align: 'center', mono: true },
          { key: 'returned', label: w.returnedQty, align: 'center', mono: true },
          { key: 'net', label: w.netQty, align: 'center', mono: true },
          { key: 'cost', label: w.cost, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => ({
          id: `use-${r.product_id}`,
          searchBlob: `${r.sku} ${r.name_ar} ${r.name_en}`,
          cells: {
            sku: r.sku,
            product: nameOf(r),
            kind: productKindName(r.kind, lang),
            unit: unitOf(r),
            used: qtyText(r.used),
            returned: qtyText(r.returned),
            net: qtyText(r.net),
            cost: opt(r.cost, num),
          },
        })),
        ...(t ? { totals: { sku: '', product: w.totals, kind: '', unit: '', used: '', returned: '', net: '', cost: opt(t.cost, num) } } : {}),
      };
    },

    dailyProduction(d: ProductionReports['daily-production'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.dailyTitle, w.dailySubtitle),
        kpis: [
          { label: w.batchCount, value: count(t?.batches), tone: 'slate' },
          { label: w.dayCount, value: count(t?.days), tone: 'slate' },
          { label: w.productionCost, value: opt(t?.total_cost, money), tone: 'emerald' },
          {
            label: w.dayAverage,
            value: t && t.total_cost !== null && t.days > 0 ? money(t.total_cost / t.days) : w.dash,
            tone: 'slate',
          },
        ],
        columns: [
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'sku', label: w.sku, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'unit', label: w.unit, align: 'center' },
          { key: 'batches', label: w.batches, align: 'center', mono: true },
          { key: 'qty', label: w.madeQty, align: 'center', mono: true },
          { key: 'cost', label: w.productionCost, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => ({
          id: `day-${r.business_date}-${r.product_id}`,
          searchBlob: `${r.business_date} ${r.sku} ${r.name_ar} ${r.name_en}`,
          cells: {
            date: r.business_date,
            sku: r.sku,
            product: nameOf(r),
            unit: unitOf(r),
            batches: String(r.batches),
            qty: qtyText(r.qty),
            cost: opt(r.total_cost, num),
          },
        })),
        ...(t ? { totals: { date: '', sku: '', product: w.totals, unit: '', batches: String(t.batches), qty: '', cost: opt(t.total_cost, num) } } : {}),
      };
    },

    productionCost(d: ProductionReports['production-cost'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.costTitle, w.costSubtitle),
        kpis: [
          { label: w.batchCount, value: count(t?.batches), tone: 'slate' },
          { label: w.productionCost, value: opt(t?.total_cost, money), tone: 'slate' },
          { label: w.estimateCost, value: opt(t?.estimate_cost, money), tone: 'emerald' },
          { label: w.difference, value: opt(t?.difference, money), tone: t && t.difference !== 0 ? 'amber' : 'slate' },
        ],
        columns: [
          { key: 'no', label: w.batchNumber, align: 'start', mono: true },
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'qty', label: w.qty, align: 'center', mono: true },
          { key: 'unitCost', label: w.unitCost, align: 'end', mono: true },
          { key: 'total', label: w.totalCost, align: 'end', mono: true },
          { key: 'estimate', label: w.estimateUnit, align: 'end', mono: true },
          { key: 'diff', label: w.differenceUnit, align: 'end', mono: true },
          { key: 'pct', label: w.differencePct, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => ({
          id: `cost-${r.id}`,
          searchBlob: `${r.batch_number} ${r.sku} ${r.name_ar} ${r.name_en}`,
          tone: r.difference !== null && r.difference > 0 ? 'warning' : 'positive',
          cells: {
            no: r.batch_number,
            date: r.business_date,
            product: nameOf(r),
            qty: `${qtyText(r.qty)} ${unitOf(r)}`.trim(),
            unitCost: costText(r.unit_cost),
            total: num(r.total_cost),
            estimate: opt(r.estimate_unit_cost, costText),
            diff: opt(r.difference, (n) => (n > 0 ? `+${costText(n)}` : costText(n))),
            pct: opt(r.difference_pct, (n) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`),
          },
          raw: { qty: String(r.qty) },
        })),
        ...(t ? { totals: { no: '', date: '', product: w.totals, qty: '', unitCost: '', total: num(t.total_cost), estimate: '', diff: '', pct: '' } } : {}),
      };
    },

    purchaseItems(d: ProductionReports['purchase-items'] | undefined): ReportDataset {
      const t = d?.totals;
      return {
        ...base(w.itemsTitle, w.itemsSubtitle),
        supportsProductFilter: true,
        kpis: [
          { label: w.lineCount, value: count(t?.lines), tone: 'slate' },
          { label: w.beforeVat, value: opt(t?.subtotal, money), tone: 'slate' },
          { label: w.vat, value: opt(t?.vat, money), tone: 'emerald' },
          { label: w.total, value: opt(t?.total, money), tone: 'slate' },
        ],
        columns: [
          { key: 'no', label: w.poNumber, align: 'start', mono: true },
          { key: 'date', label: w.date, align: 'start', mono: true },
          { key: 'supplier', label: w.supplier, align: 'start' },
          { key: 'product', label: w.product, align: 'start' },
          { key: 'supplierQty', label: w.supplierQty, align: 'center' },
          { key: 'unitPrice', label: w.unitPrice, align: 'end', mono: true },
          { key: 'baseQty', label: w.baseQty, align: 'center' },
          { key: 'baseCost', label: w.baseCost, align: 'end', mono: true },
          { key: 'sub', label: w.beforeVat, align: 'end', mono: true },
          { key: 'vat', label: w.vat, align: 'end', mono: true },
          { key: 'total', label: w.lineTotal, align: 'end', mono: true },
        ],
        rows: (d?.rows ?? []).map((r) => ({
          id: `pi-${r.id}`,
          searchBlob: `${r.purchase_number} ${r.supplier_name} ${r.sku} ${r.name_ar} ${r.name_en}`,
          cells: {
            no: r.purchase_number,
            date: r.business_date,
            supplier: r.supplier_name,
            product: nameOf(r),
            supplierQty: `${qtyText(r.unit_qty)} ${lang === 'ar' ? r.unit_ar : r.unit_en || r.unit_ar}`.trim(),
            unitPrice: num(r.unit_price),
            baseQty: `${qtyText(r.qty)} ${lang === 'ar' ? r.base_unit_ar : r.base_unit_en || r.base_unit_ar}`.trim(),
            baseCost: costText(r.unit_cost),
            sub: num(r.line_subtotal),
            vat: num(r.line_vat),
            total: num(r.line_total),
          },
          raw: { supplierQty: String(r.unit_qty), baseQty: String(r.qty) },
        })),
        ...(t
          ? {
              totals: { no: '', date: '', supplier: '', product: w.totals, supplierQty: '', unitPrice: '', baseQty: '', baseCost: '', sub: num(t.subtotal), vat: num(t.vat), total: num(t.total) },
            }
          : {}),
      };
    },
  };
}
