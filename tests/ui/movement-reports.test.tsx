// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportsCenterView } from '../../src/features/reports/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import { riyadhToday } from '../../shared/dates.ts';
import type { Product, ServerReports } from '../../shared/types.ts';
import { PRODUCT, SETTINGS, admin, callback, fakeReports, resolves, withQueries } from './fixtures.ts';

// The reports screen's stock movement reports, computed by the server (R6.1d,
// 2026-12-05): an item's operations (with the product filter sent to the
// server) and the write-offs (asked again once one is recorded). Figures of
// tests/api/movement-reports.test.ts. Since stage C (2026-12-14) the write-offs
// are waste with its reason and the shortage adjustments, recorded through the
// waste window.
const MEAT: Product = { ...PRODUCT, id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', cost_price: 18, stock_qty: 95 };
const JUICE: Product = { ...PRODUCT, id: 1, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', stock_qty: 440 };

const JUICE_MOVE = { product_id: 1, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', unit_ar: 'حبة', unit_en: 'Piece', unit_cost: 2.5, user_name: '', notes: '' };
const MEAT_MOVE = { product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', unit_ar: 'كجم', unit_en: 'kg', unit_cost: 18, user_name: '', notes: '' };

const REPORTS: Partial<ServerReports> = {
  'stock-movements': {
    rows: [
      // The unit, the balance before, the cost and the user came with stage D (2026-12-14); a sale from before migration 012 kept no cost.
      { ...JUICE_MOVE, id: 91, created_at: '2026-11-21T09:00:00.000Z', type: 'adjustment', qty_delta: 5, balance_before: 435, balance_after: 440, unit_cost: 2.5, user_name: 'المالك', reference_no: 'ADJ-1', notes: 'جرد' },
      { ...MEAT_MOVE, id: 89, created_at: '2026-11-20T22:30:00.000Z', type: 'adjustment', qty_delta: -2, balance_before: 97, balance_after: 95, reference_no: 'WST-1' },
      { ...JUICE_MOVE, id: 3, created_at: '2026-11-20T09:00:00.000Z', type: 'sale', qty_delta: -1, balance_before: 500, balance_after: 499, unit_cost: null, user_name: 'كاشير', reference_no: 'INV-2026-00001' },
      { ...MEAT_MOVE, id: 2, created_at: '2026-11-19T09:00:00.000Z', type: 'production_out', qty_delta: -2.4, balance_before: 99.4, balance_after: 97, unit_cost: 0.021974, reference_no: 'PRD-2026-00001' },
      { ...MEAT_MOVE, id: 1, created_at: '2026-11-19T08:00:00.000Z', type: 'waste', qty_delta: -0.6, balance_before: 100, balance_after: 99.4, reference_no: 'WST-2026-00001' },
    ],
    row_count: 89,
    totals: { count: 89, qty_in: 25, qty_out: 90 },
  },
  wastage: {
    rows: [
      { id: 89, created_at: '2026-11-20T22:30:00.000Z', product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', type: 'waste', reason: 'expired', qty: 2, unit_cost: 18, loss: 36, reference_no: 'WST-1', notes: 'من الأمس' },
      { id: 88, created_at: '2026-11-20T09:00:00.000Z', product_id: 2, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', type: 'adjustment', reason: null, qty: 3, unit_cost: 18, loss: 54, reference_no: 'WST-0', notes: 'تالف' },
    ],
    row_count: 2,
    totals: { qty: 5, loss: 90, stock_value: 3470 },
    by_reason: [
      { reason: 'expired', count: 1, loss: 36 },
      { reason: null, count: 1, loss: 54 },
    ],
  },
};

function renderReports(load: LoadReport) {
  const onRecordWaste = resolves(true);
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={admin()}
        settings={SETTINGS}
        products={[JUICE, MEAT]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onRecordWaste={onRecordWaste}
        onNotify={callback()}
        onLoadReport={load}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
  return { onRecordWaste };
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
    // The balance before and after, the unit, the cost and who made it (stage D).
    expect(row('ADJ-1')).toMatch(/عصير.*تسوية \/ إهلاك.*\+5.*435.*440.*حبة.*2\.50.*المالك.*جرد/);
    // A movement from before migration 012 kept no cost: a dash.
    expect(row('INV-2026-00001')).toMatch(/بيع.*-1.*500.*499.*حبة.*—.*كاشير/);
    // Production and waste by their own names (production showed as an adjustment before 2026-12-14).
    expect(row('PRD-2026-00001')).toMatch(/لحم.*استهلاك إنتاج.*-2\.4.*99\.4.*97.*كجم.*0\.021974/);
    expect(row('WST-2026-00001')).toMatch(/لحم.*تالف.*-0\.6.*100.*99\.4.*كجم.*18\.00/);
    const headings = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headings).toEqual(['التاريخ', 'الصنف', 'نوع العملية', 'الكمية', 'الرصيد قبل', 'الرصيد بعد', 'الوحدة', 'تكلفة الوحدة', 'المستخدم', 'المرجع', 'ملاحظات']);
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
  it('shows each write-off with its reason and loss, the loss per reason, and the loss against the stock value', async () => {
    renderReports(fakeReports(REPORTS));
    openReport('تقرير إهلاك منتجات');
    await screen.findByText('WST-0');
    expect(row('WST-1')).toMatch(/MEAT.*لحم.*2.*18\.00.*36\.00.*منتهي الصلاحية.*من الأمس/);
    // A shortage adjustment (decision C3a) has no reason of its own.
    expect(row('WST-0')).toMatch(/MEAT.*لحم.*3.*18\.00.*54\.00.*تسوية عجز.*تالف/);
    expect(kpi('منتهي الصلاحية')).toMatch(/1 عملية · .*36\.00/);
    expect(kpi('تسوية عجز')).toMatch(/1 عملية · .*54\.00/);
    expect(kpi('عمليات الإهلاك')).toContain('2');
    expect(kpi('خسارة الإهلاك (بالتكلفة)')).toMatch(/90\.00/);
    // 90 / 3,470 = 2.59%
    expect(kpi('نسبة من قيمة المخزون')).toContain('2.59%');
    expect(totalsRow()).toMatch(/إجمالي الإهلاك.*5.*90\.00/);
  });

  it('records waste through the waste window, then asks for the figures again', async () => {
    const load = fakeReports(REPORTS);
    const { onRecordWaste } = renderReports(load);
    openReport('تقرير إهلاك منتجات');
    await screen.findByText('WST-0');
    const asked = load.asked.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /تسجيل تالف/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('الصنف'), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('الكمية التالفة'), { target: { value: '4' } });
    const save = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'تسجيل التالف' });
    // A reason must be chosen first.
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('السبب'), { target: { value: 'spoiled' } });
    fireEvent.click(save);
    await waitFor(() => expect(onRecordWaste).toHaveBeenCalledWith({ product_id: 2, qty: 4, reason: 'spoiled', notes: '' }));
    await waitFor(() => expect(load.asked.mock.calls.length).toBeGreaterThan(asked));
  });
});
