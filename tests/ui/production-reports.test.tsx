// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportsCenterView } from '../../src/features/reports/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import { riyadhToday } from '../../shared/dates.ts';
import type { Product, ServerReports } from '../../shared/types.ts';
import { PRODUCT, SETTINGS, admin, callback, fakeReports, resolves, withQueries } from './fixtures.ts';

// The inventory and production reports (owner, 2026-12-14, the restaurant
// manager's spec, stage D): the five reports of the new section, from the
// server, and the stocktake's kind filter, which gives the raw materials
// report. Figures of tests/api/inventory-scenario.test.ts.

const WATER: Product = { ...PRODUCT, id: 1, sku: 'WATER', name_ar: 'ماء', name_en: 'Water', kind: 'stocked', unit_ar: 'حبة', unit_en: 'Piece', cost_price: 0.833333, sell_price: 1, stock_qty: 70, min_stock_alert: 100 };
const MEAT: Product = { ...PRODUCT, id: 3, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', unit_ar: 'جم', unit_en: 'g', cost_price: 0.02, sell_price: 0, stock_qty: 4600, min_stock_alert: 0 };
const SKEWER: Product = { ...PRODUCT, id: 7, sku: 'SKEWER', name_ar: 'سيخ أقاشي', name_en: 'Skewer', kind: 'prepared', unit_ar: 'حبة', unit_en: 'Piece', cost_price: 3.395, sell_price: 15, stock_qty: 12, min_stock_alert: 20 };
const DISH: Product = { ...PRODUCT, id: 9, sku: 'DISH', kind: 'dish', stock_qty: 0 };

const named = { sku: 'SKEWER', name_ar: 'سيخ أقاشي', name_en: 'Skewer', unit_ar: 'حبة', unit_en: 'Piece' };
const REPORTS: Partial<ServerReports> = {
  'prepared-products': {
    rows: [{ product_id: 7, ...named, opening: 0, produced: 20, sold: 3, wasted: 5, used: 0, other: 0, closing: 12 }],
    row_count: 1,
    totals: { products: 1, produced: 1, out_of_stock: 0, wasted: 1 },
  },
  'raw-consumption': {
    rows: [
      { product_id: 3, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', unit_ar: 'جم', unit_en: 'g', kind: 'raw', used: 2640, returned: 240, net: 2400, cost: 48 },
      { product_id: 6, sku: 'BREAD', name_ar: 'خبز', name_en: 'Bread', unit_ar: 'حبة', unit_en: 'Piece', kind: 'raw', used: 40, returned: 0, net: 40, cost: 10 },
    ],
    row_count: 2,
    totals: { products: 2, cost: 58 },
  },
  'daily-production': {
    rows: [{ business_date: '2026-12-14', product_id: 7, ...named, batches: 1, qty: 20, total_cost: 67.9 }],
    row_count: 1,
    totals: { batches: 1, days: 1, total_cost: 67.9 },
  },
  'production-cost': {
    rows: [
      {
        id: 1,
        batch_number: 'PRD-2026-00001',
        business_date: '2026-12-14',
        product_id: 7,
        ...named,
        qty: 20,
        unit_cost: 3.395,
        total_cost: 67.9,
        estimate_unit_cost: 3.63188,
        difference: -0.23688,
        difference_pct: -6.52,
      },
    ],
    row_count: 1,
    totals: { batches: 1, total_cost: 67.9, estimate_cost: 72.64, difference: -4.74 },
  },
  'purchase-items': {
    rows: [
      {
        id: 1,
        purchase_id: 1,
        purchase_number: 'PO-2026-00001',
        business_date: '2026-12-14',
        supplier_name: 'مورد المطعم',
        product_id: 1,
        sku: 'WATER',
        name_ar: 'ماء',
        name_en: 'Water',
        unit_qty: 2,
        unit_ar: 'كرتونة',
        unit_en: 'Carton',
        unit_price: 30,
        qty: 72,
        base_unit_ar: 'حبة',
        base_unit_en: 'Piece',
        unit_cost: 0.833333,
        line_subtotal: 60,
        line_vat: 9,
        line_total: 69,
      },
    ],
    row_count: 1,
    totals: { lines: 1, subtotal: 60, vat: 9, total: 69 },
  },
};

function renderReports(load: LoadReport) {
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={admin()}
        settings={SETTINGS}
        products={[WATER, MEAT, SKEWER, DISH]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onRecordWaste={resolves(true)}
        onNotify={callback()}
        onLoadReport={load}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
}

const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const kpi = (label: string) => screen.getAllByText(label)[0].parentElement?.textContent ?? '';
const row = (text: string) => screen.getAllByText(text)[0].closest('tr')?.textContent ?? '';
const totalsRow = () => [...document.querySelectorAll('tr')].pop()?.textContent ?? '';
const headings = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const month = () => ({ from: `${riyadhToday().slice(0, 7)}-01`, to: riyadhToday() });

describe('the inventory and production section', () => {
  it('starts closed and lists its five reports once opened', () => {
    render(
      withQueries()(
        <ReportsCenterView
          lang="ar"
          currentUser={admin()}
          settings={SETTINGS}
          products={[]}
          onCreateVoucher={resolves(true)}
          onVoidVoucher={resolves(true)}
          onRecordWaste={resolves(true)}
          onNotify={callback()}
          onLoadReport={fakeReports()}
        />
      )
    );
    const section = screen.getByText('تقارير المخزون والإنتاج').closest('section');
    expect(section).not.toBeNull();
    // Every group starts closed (owner, 2026-12-15).
    const header = within(section as HTMLElement).getAllByRole('button')[0];
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(within(section as HTMLElement).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(header);
    const names = within(section as HTMLElement)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names.slice(1)).toEqual(['تقرير المنتجات المحضّرة', 'تقرير استهلاك المواد الخام', 'تقرير الإنتاج اليومي', 'تقرير تكلفة الإنتاج', 'تقرير أصناف المشتريات']);
  });
});

describe('the prepared products (decision D2a)', () => {
  it('shows the balance at the start and the end, and what was made, sold, wasted and used', async () => {
    const load = fakeReports(REPORTS);
    renderReports(load);
    openReport('تقرير المنتجات المحضّرة');
    await screen.findByText('SKEWER');
    expect(load.asked).toHaveBeenLastCalledWith('prepared-products', month());
    expect(headings()).toEqual(['SKU', 'الصنف', 'الوحدة', 'أول الفترة', 'المُنتَج (+)', 'المبيع (-)', 'التالف (-)', 'المستخدم في الإنتاج (-)', 'تسويات (±)', 'المتبقي آخر الفترة']);
    expect(row('SKEWER')).toBe('SKEWERسيخ أقاشيحبة020350012');
    expect(kpi('المنتجات المحضّرة')).toContain('1');
    expect(kpi('سُجّل منها تالف')).toContain('1');
  });
});

describe('the raw materials used', () => {
  it('shows what was taken, given back and used net, at its cost, with the total', async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير استهلاك المواد الخام');
    await screen.findByText('MEAT');
    expect(row('MEAT')).toMatch(/لحم.*مادة خام.*جم.*2640.*240.*2400.*48\.00/);
    expect(row('BREAD')).toMatch(/خبز.*مادة خام.*حبة.*40.*0.*40.*10\.00/);
    expect(kpi('الأعلى تكلفة')).toContain('لحم');
    expect(kpi('مواد أعادتها دفعات ملغاة')).toContain('1');
    expect(kpi('تكلفة الاستهلاك')).toMatch(/58\.00/);
    expect(totalsRow()).toMatch(/الإجمالي.*58\.00/);
  });
});

describe('the daily production', () => {
  it('shows the batches of each day and product, and the average cost a day', async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير الإنتاج اليومي');
    await screen.findByText('SKEWER');
    expect(row('SKEWER')).toMatch(/2026-12-14.*سيخ أقاشي.*حبة.*1.*20.*67\.90/);
    expect(kpi('أيام الإنتاج')).toContain('1');
    expect(kpi('متوسط تكلفة اليوم')).toMatch(/67\.90/);
    expect(totalsRow()).toMatch(/الإجمالي.*1.*67\.90/);
  });
});

describe('the production cost (decision D3a)', () => {
  it("shows each batch's cost a unit beside the recipe's estimate today, and the difference", async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير تكلفة الإنتاج');
    await screen.findByText('PRD-2026-00001');
    expect(row('PRD-2026-00001')).toMatch(/2026-12-14.*سيخ أقاشي.*20 حبة.*3\.395.*67\.90.*3\.63188.*-0\.23688.*-6\.52%/);
    expect(kpi('التكلفة بتقدير الوصفة اليوم')).toMatch(/72\.64/);
    expect(kpi('الفرق عن التقدير')).toMatch(/-4\.74/);
  });
});

describe('the purchased items (decision D1a)', () => {
  it("shows each line in the supplier's unit beside what entered stock, and asks for the one product chosen", async () => {
    const load = fakeReports(REPORTS);
    renderReports(load);
    openReport('تقرير أصناف المشتريات');
    await screen.findByText('PO-2026-00001');
    expect(row('PO-2026-00001')).toMatch(/مورد المطعم.*ماء.*2 كرتونة.*30\.00.*72 حبة.*0\.833333.*60\.00.*9\.00.*69\.00/);
    expect(kpi('عدد السطور')).toContain('1');
    expect(totalsRow()).toMatch(/الإجمالي.*60\.00.*9\.00.*69\.00/);
    fireEvent.change(screen.getByDisplayValue('جميع الأصناف'), { target: { value: '1' } });
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('purchase-items', { ...month(), productId: 1 }));
  });
});

describe("the stocktake's kind filter: the raw materials report", () => {
  it('shows every product that holds stock with its kind, or one kind with its own totals', async () => {
    renderReports(fakeReports());
    openReport('تقرير جرد المخازن');
    expect(headings()).toEqual(['SKU', 'الصنف', 'التصنيف', 'النوع', 'الوحدة', 'الرصيد الدفتري', 'التكلفة', 'قيمة الجرد', 'الصلاحية']);
    // No dish: it holds no stock.
    expect(screen.queryByText('DISH')).toBeNull();
    expect(row('MEAT')).toMatch(/لحم.*مادة خام.*جم.*4600/);
    expect(row('SKEWER')).toMatch(/محضّر.*حبة.*12/);
    expect(screen.getByRole('button', { name: 'كل الأصناف' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'مواد خام' }));
    expect(screen.queryByText('WATER')).toBeNull();
    expect(screen.queryByText('SKEWER')).toBeNull();
    expect(screen.getByText('MEAT')).not.toBeNull();
    // 4600 g at 0.02: 92.00.
    expect(totalsRow()).toMatch(/4600.*92\.00/);
    expect(kpi('إجمالي الأصناف')).toContain('1');

    fireEvent.click(screen.getByRole('button', { name: 'منتجات محضّرة' }));
    expect(screen.getByText('SKEWER')).not.toBeNull();
    expect(screen.queryByText('MEAT')).toBeNull();
  });
});

describe('the low stock report', () => {
  it('shows the unit and the kind of each product below its alert', () => {
    renderReports(fakeReports());
    openReport('تقرير النواقص');
    expect(headings()).toEqual(['SKU', 'الصنف', 'النوع', 'الوحدة', 'الرصيد الحالي', 'حد الطلب', 'الكمية المقترحة', 'الحالة']);
    expect(row('WATER')).toMatch(/ماء.*صنف مخزني.*حبة.*70.*100/);
    expect(row('SKEWER')).toMatch(/سيخ أقاشي.*محضّر.*حبة.*12.*20/);
  });
});
