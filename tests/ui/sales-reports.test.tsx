// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportsCenterView } from '../../src/components/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import { riyadhToday } from '../../shared/dates.ts';
import type { Invoice, SalesReports } from '../../shared/types.ts';
import { INVOICE, SETTINGS, admin, callback, fakeReports, resolves, withQueries } from './fixtures.ts';

// The reports screen's sales and returns reports, computed by the server
// (R6.1b, 2026-12-05): the screen asks for the period and shows the server's
// figures in the tables it always had. The figures are those of
// tests/api/sales-reports.test.ts.
const D1 = '2026-11-20';
const D2 = '2026-11-21';

const REPORTS: Partial<SalesReports> = {
  'daily-sales': {
    days: [
      { date: D2, sales: 1, returns: 2, subtotal: -18, vat: -2.7, total: -20.7 },
      { date: D1, sales: 105, returns: 0, subtotal: 2089, vat: 313.35, total: 2402.35 },
    ],
    totals: { sales: 106, returns: 2, subtotal: 2071, vat: 310.65, total: 2381.65 },
  },
  'payment-methods': {
    cash: { invoices: 104, received: 2389.35, refunded: 23 },
    card: { invoices: 1, received: 38.3, refunded: 23 },
    split: { invoices: 1, sales_total: 25.3, returns_total: 0 },
  },
  'top-items': {
    rows: [
      { product_id: 1, sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', qty: 103, revenue: 2060, profit: 1133 },
      { product_id: 3, sku: 'COLA', name_ar: 'كولا', name_en: 'Cola', qty: 3, revenue: 9, profit: null },
    ],
    row_count: 2,
    totals: { qty: 106, revenue: 2069 },
  },
  'credit-notes': {
    rows: [{ id: 9, invoice_number: 'CN-2026-00002', related_invoice_number: 'INV-2026-00105', created_at: '2026-11-21T09:00:00.000Z', customer_name: 'شركة الأفق', vat_total: 3, grand_total: 23 }],
    row_count: 1,
    totals: { count: 1, subtotal: 20, vat: 3, total: 23 },
  },
  'gross-profit': {
    rows: [
      { id: 8, invoice_number: 'INV-2026-00106', invoice_type_code: '388', created_at: '2026-11-21T08:00:00.000Z', customer_name: 'مؤسسة النخيل', revenue: 22, cost: 9.5 },
      { id: 9, invoice_number: 'CN-2026-00002', invoice_type_code: '381', created_at: '2026-11-21T09:00:00.000Z', customer_name: 'شركة الأفق', revenue: -20, cost: -8 },
    ],
    row_count: 5001,
    totals: { net_sales: 100_020, cost: 0, profit: 100_020 },
  },
  'slow-movers': {
    rows: [
      { product_id: 6, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', stock_qty: 10, sold: 0, last_sale: null, capital: 180 },
      { product_id: 4, sku: 'WATER', name_ar: 'ماء', name_en: 'Water', stock_qty: 99, sold: 1, last_sale: D2, capital: 49.5 },
    ],
    row_count: 2,
    totals: { zero_sale: 1, capital: 229.5, stock_value: 459 },
  },
};

function renderReports(load: LoadReport = fakeReports(REPORTS), invoices: Invoice[] = []) {
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={admin()}
        settings={SETTINGS}
        invoices={invoices}
        products={[]}
        customers={[]}
        suppliers={[]}
        purchases={[]}
        movements={[]}
        vouchers={[]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onStockMovement={resolves(true)}
        onNotify={callback()}
        onLoadReport={load}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
}

const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const kpi = (label: string) => screen.getByText(label).parentElement?.textContent ?? '';
const row = (text: string) => screen.getByText(text).closest('tr')?.textContent ?? '';
const notice = () => screen.queryByRole('status')?.textContent ?? '';

describe('the sales reports come from the server', () => {
  it('asks for this month by default (owner, 2026-12-05), then for the period chosen', async () => {
    const load = fakeReports(REPORTS);
    renderReports(load);
    openReport('تقرير المبيعات اليومي');
    await screen.findByText('2402.35');
    const today = riyadhToday();
    expect(load.asked).toHaveBeenCalledWith('daily-sales', { from: `${today.slice(0, 7)}-01`, to: today });
    const [from, to] = document.querySelectorAll<HTMLInputElement>('input[type=date]');
    expect([from.value, to.value]).toEqual([`${today.slice(0, 7)}-01`, today]);
    fireEvent.click(screen.getByRole('button', { name: 'الكل' }));
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', {}));
    fireEvent.click(screen.getByRole('button', { name: 'اليوم' }));
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', { from: today, to: today }));
  });

  it('shows the daily sales with their indicators and totals', async () => {
    renderReports();
    openReport('تقرير المبيعات اليومي');
    await screen.findByText('2402.35');
    expect(kpi('أيام البيع')).toContain('2');
    expect(kpi('فواتير البيع')).toContain('106');
    expect(kpi('صافي المبيعات (شامل)')).toMatch(/2,381\.65/);
    expect(row(D2)).toContain('-20.70');
    expect(row('الإجمالي')).toContain('2381.65');
  });

  it('shows the payment methods, a split sale for reference only', async () => {
    renderReports();
    openReport('تقرير المبيعات حسب طرق الدفع');
    await screen.findByText('نقدي (Cash)');
    expect(row('نقدي (Cash)')).toMatch(/104.*2389\.35.*23\.00.*2366\.35/);
    expect(row('فواتير الدفع المقسم (موزعة أعلاه)')).toMatch(/25\.30.*—/);
    expect(kpi('الإجمالي المحصل')).toMatch(/2,381\.65/);
  });

  it('shows a dash for a profit the user may not see', async () => {
    renderReports();
    openReport('تقرير الأصناف الأكثر مبيعاً');
    await screen.findByText('SHAW');
    expect(row('SHAW')).toContain('1133.00');
    expect(row('COLA')).toMatch(/9\.00\s*—$/);
    expect(kpi('الأعلى مبيعاً')).toContain('شاورما');
  });

  it('lists the credit notes with their original invoices', async () => {
    renderReports();
    openReport('تقرير فواتير المرتجعات');
    await screen.findByText('CN-2026-00002');
    expect(row('CN-2026-00002')).toMatch(/INV-2026-00105.*شركة الأفق.*3\.00.*23\.00/);
    expect(kpi('إجمالي المسترد')).toMatch(/23\.00/);
  });

  it('says when it shows only part of the rows, the totals still whole', async () => {
    renderReports();
    openReport('تقرير مجمل الربح');
    await screen.findByText('INV-2026-00106');
    expect(notice()).toContain('يعرض أول 2 سطر من 5001');
    expect(row('INV-2026-00106')).toMatch(/22\.00.*9\.50.*12\.50.*56\.8%/);
    expect(row('CN-2026-00002')).toMatch(/-20\.00.*-8\.00.*-12\.00/);
    expect(row('إجمالي الفترة')).toContain('100020.00');
  });

  it('shows the slow-moving items, never sold and slow apart', async () => {
    renderReports();
    openReport('تقرير ركود الأصناف');
    await screen.findByText('لحم');
    expect(row('لحم')).toMatch(/لم يبع.*180\.00.*راكد \(0 مبيعات\)/);
    expect(row('ماء')).toMatch(new RegExp(`${D2}.*49\\.50.*بطيء الحركة`));
    expect(kpi('نسبة من قيمة المخزون')).toContain('50.0%');
  });

  it('opens the customer reports on an empty period', async () => {
    renderReports();
    openReport('تقرير مبيعات وكشوفات العملاء');
    await waitFor(() => expect(kpi('إجمالي العملاء المسجلين')).toContain('0'));
    fireEvent.click(screen.getByRole('button', { name: /دليل التقارير/ }));
    openReport('تقرير أرباح من عملاء خلال فترة زمنية');
    await waitFor(() => expect(kpi('عدد العملاء النشطين')).toContain('0'));
  });
});

describe('while the figures are not there', () => {
  it('says the report is being computed, then that it failed', async () => {
    let answer: (value: null) => void = () => {};
    const load: LoadReport = () => new Promise((resolve) => (answer = resolve));
    renderReports(load);
    openReport('تقرير الأصناف المرتجعة');
    expect(notice()).toBe('جاري حساب التقرير في الخادم...');
    expect(kpi('أصناف مرتجعة')).toContain('—');
    answer(null);
    await waitFor(() => expect(notice()).toBe('تعذّر تحميل التقرير، حاول مرة أخرى.'));
  });

  it('asks nothing for a period that ends before it starts', async () => {
    const load = fakeReports(REPORTS);
    renderReports(load);
    openReport('تقرير المبيعات اليومي');
    await screen.findByText('2402.35');
    const [from, to] = document.querySelectorAll<HTMLInputElement>('input[type=date]');
    fireEvent.change(from, { target: { value: D2 } });
    fireEvent.change(to, { target: { value: D1 } });
    await waitFor(() => expect(notice()).toBe('تاريخ البداية بعد تاريخ النهاية'));
    expect(load.asked).not.toHaveBeenCalledWith('daily-sales', { from: D2, to: D1 });
  });
});

describe('the notice about the latest 100 invoices', () => {
  it('stays on the reports computed in the browser, not on the server ones', async () => {
    const many: Invoice[] = Array.from({ length: 100 }, (_, i) => ({ ...INVOICE, id: 1000 + i, invoice_number: `INV-2026-${1000 + i}` }));
    renderReports(fakeReports(REPORTS), many);
    expect(screen.getByRole('note').textContent).toContain('تقارير المبيعات والمرتجعات والمشتريات والسندات محسوبة في الخادم');
    openReport('تقرير المبيعات اليومي');
    await screen.findByText('2402.35');
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /دليل التقارير/ }));
    openReport('تقرير ميزان المراجعة');
    expect(within(document.body).getByRole('note')).toBeTruthy();
  });
});
