// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportsCenterView } from '../../src/components/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import { riyadhToday } from '../../shared/dates.ts';
import type { Product, ServerReports } from '../../shared/types.ts';
import { PRODUCT, SETTINGS, admin, callback, fakeReports, resolves, withQueries } from './fixtures.ts';

// The reports screen's stock movement reports, computed by the server (R6.1d,
// 2026-12-05): an item's operations (with the product filter sent to the
// server) and the write-offs (asked again once one is recorded). Figures of
// tests/api/movement-reports.test.ts.
const MEAT: Product = { ...PRODUCT, id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', cost_price: 18, stock_qty: 95 };
const JUICE: Product = { ...PRODUCT, id: 1, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', stock_qty: 440 };

const REPORTS: Partial<ServerReports> = {
  'stock-movements': {
    rows: [
      { id: 91, created_at: '2026-11-21T09:00:00.000Z', product_id: 1, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', type: 'adjustment', qty_delta: 5, balance_after: 440, reference_no: 'ADJ-1', notes: 'جرد' },
      { id: 89, created_at: '2026-11-20T22:30:00.000Z', product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', type: 'adjustment', qty_delta: -2, balance_after: 95, reference_no: 'WST-1', notes: '' },
      { id: 3, created_at: '2026-11-20T09:00:00.000Z', product_id: 1, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', type: 'sale', qty_delta: -1, balance_after: 499, reference_no: 'INV-2026-00001', notes: '' },
    ],
    row_count: 89,
    totals: { count: 89, qty_in: 25, qty_out: 90 },
  },
  wastage: {
    rows: [
      { id: 89, created_at: '2026-11-20T22:30:00.000Z', product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', qty: 2, unit_cost: 18, loss: 36, reference_no: 'WST-1', notes: 'منتهي' },
      { id: 88, created_at: '2026-11-20T09:00:00.000Z', product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', qty: 3, unit_cost: 18, loss: 54, reference_no: 'WST-0', notes: 'تالف' },
    ],
    row_count: 2,
    totals: { qty: 5, loss: 90, stock_value: 3470 },
  },
};

function renderReports(load: LoadReport) {
  const onStockMovement = resolves(true);
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={admin()}
        settings={SETTINGS}
        invoices={[]}
        products={[JUICE, MEAT]}
        purchases={[]}
        vouchers={[]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onStockMovement={onStockMovement}
        onNotify={callback()}
        onLoadReport={load}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
  return { onStockMovement };
}

const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const kpi = (label: string) => screen.getAllByText(label)[0].parentElement?.textContent ?? '';
const row = (text: string) => screen.getByText(text).closest('tr')?.textContent ?? '';
const totalsRow = () => [...document.querySelectorAll('tr')].pop()?.textContent ?? '';

describe("an item's operations come from the server", () => {
  it('shows every movement of the period with what came in and went out', async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير عمليات صنف خلال فترة زمنية');
    await screen.findByText('INV-2026-00001');
    expect(kpi('عدد العمليات')).toContain('89');
    expect(kpi('الوارد (+)')).toContain('+25');
    expect(kpi('المنصرف (-)')).toContain('-90');
    expect(kpi('صافي الحركة')).toContain('-65');
    expect(row('ADJ-1')).toMatch(/عصير.*تسوية \/ إهلاك.*\+5.*440.*جرد/);
    expect(row('INV-2026-00001')).toMatch(/بيع.*-1.*499/);
  });

  it('asks the server for the one product chosen', async () => {
    const load = fakeReports(REPORTS);
    renderReports(load);
    openReport('تقرير عمليات صنف خلال فترة زمنية');
    await screen.findByText('INV-2026-00001');
    const productFilter = screen.getByDisplayValue('جميع الأصناف');
    fireEvent.change(productFilter, { target: { value: '2' } });
    const today = riyadhToday();
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('stock-movements', { from: `${today.slice(0, 7)}-01`, to: today, productId: 2 }));
    fireEvent.change(productFilter, { target: { value: 'all' } });
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('stock-movements', { from: `${today.slice(0, 7)}-01`, to: today }));
  });
});

describe('the write-offs come from the server', () => {
  it('shows each write-off with its loss, and the loss against the stock value', async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير إهلاك منتجات');
    await screen.findByText('WST-0');
    expect(row('WST-1')).toMatch(/MEAT.*لحم.*2.*18\.00.*36\.00.*منتهي/);
    expect(kpi('عمليات الإهلاك')).toContain('2');
    expect(kpi('خسارة الإهلاك (بالتكلفة)')).toMatch(/90\.00/);
    // 90 / 3,470 = 2.59%
    expect(kpi('نسبة من قيمة المخزون')).toContain('2.59%');
    expect(totalsRow()).toMatch(/إجمالي الإهلاك.*5.*90\.00/);
  });

  it('asks for the figures again once a write-off is recorded', async () => {
    const load = fakeReports(REPORTS);
    const { onStockMovement } = renderReports(load);
    openReport('تقرير إهلاك منتجات');
    await screen.findByText('WST-0');
    const asked = load.asked.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /تسجيل إهلاك منتج/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByText('الكمية المهلكة').parentElement!.querySelector('input')!, { target: { value: '4' } });
    // The reason is required by the form.
    fireEvent.change(within(dialog).getByText('سبب الإهلاك / ملاحظات').parentElement!.querySelector('input')!, { target: { value: 'تالف' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'خصم وتسجيل الإهلاك' }));
    await waitFor(() => expect(onStockMovement).toHaveBeenCalledWith(expect.objectContaining({ product_id: 2, type: 'adjustment', qty: -4 })));
    await waitFor(() => expect(load.asked.mock.calls.length).toBeGreaterThan(asked));
  });
});
