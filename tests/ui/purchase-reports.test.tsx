// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReportsCenterView } from '../../src/components/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import type { ServerReports } from '../../shared/types.ts';
import { SETTINGS, admin, callback, fakeReports, makeUser, resolves, withQueries } from './fixtures.ts';

// The reports screen's purchases, suppliers and vouchers reports, computed by
// the server (R6.1c, 2026-12-05): the server's figures in the tables the
// screen always had, the voucher buttons kept, and the figures asked again
// after a voucher is added or voided. Figures of tests/api/purchase-reports.test.ts.
const D1 = '2026-11-20';
const D2 = '2026-11-21';

const REPORTS: Partial<ServerReports> = {
  purchases: {
    rows: [
      { id: 104, purchase_number: 'PO-2026-00104', business_date: D2, supplier_name: 'مزرعة اللحوم', supplier_invoice_no: 'F-9', subtotal: 180, vat_total: 27, grand_total: 207, due: 107 },
      { id: 50, purchase_number: 'PO-2026-00050', business_date: D1, supplier_name: 'مورد المشروبات', supplier_invoice_no: '', subtotal: 4, vat_total: 0.6, grand_total: 4.6, due: 0 },
    ],
    row_count: 103,
    totals: { count: 103, subtotal: 674, vat: 101.1, total: 775.1, paid: 614.6, due: 160.5 },
  },
  'purchases-by-supplier': {
    rows: [{ supplier_id: 2, name: 'مورد المشروبات', invoices: 101, subtotal: 404, vat: 60.6, total: 464.6, due: 0 }],
    row_count: 1,
    totals: { total: 464.6, paid: 464.6, due: 0 },
  },
  'supplier-payables': {
    rows: [{ id: 1, name_ar: 'مزرعة اللحوم', name_en: 'Meat Farm', vat_number: '300000000000003', invoices: 2, total: 310.5, paid: 150, due: 160.5 }],
    row_count: 1,
    totals: { suppliers: 1, invoices: 2, total: 310.5, paid: 150, due: 160.5 },
  },
  vouchers: {
    rows: [
      { id: 7, voucher_number: 'PAY-2026-00007', voucher_date: D2, voucher_type: 'payment', payment_channel: 'cash', party_name: 'فني', category: 'صيانة', notes: '', amount: 75, status: 'void', void_reason: 'خطأ في المبلغ' },
      { id: 6, voucher_number: 'PAY-2026-00006', voucher_date: D2, voucher_type: 'payment', payment_channel: 'bank', party_name: 'المالك', category: 'إيجار', notes: '', amount: 1200, status: 'active', void_reason: '' },
      { id: 5, voucher_number: 'RCV-2026-00005', voucher_date: D1, voucher_type: 'receipt', payment_channel: 'cash', party_name: 'تأجير المساحة', category: 'إيرادات أخرى', notes: '', amount: 500, status: 'active', void_reason: '' },
    ],
    row_count: 3,
    totals: { receipts: 500, payments: 1200, active: 2 },
  },
  'operating-expenses': {
    rows: [{ id: 6, voucher_number: 'PAY-2026-00006', voucher_date: D2, category: 'إيجار', party_name: 'المالك', notes: '', payment_channel: 'bank', amount: 1200 }],
    row_count: 1,
    totals: { total: 1200, cash: 0, bank: 1200 },
  },
  'revenues-expenses': {
    rows: [
      { kind: 'credit_note', id: 9, date: D2, reference: 'CN-2026-00001', party: 'عميل نقدي', category: '', amount: -20 },
      { kind: 'purchase', id: 104, date: D2, reference: 'PO-2026-00104', party: 'مزرعة اللحوم', category: '', amount: 180 },
      { kind: 'payment', id: 6, date: D2, reference: 'PAY-2026-00006', party: 'المالك', category: 'إيجار', amount: 1200 },
      { kind: 'sale', id: 8, date: D1, reference: 'INV-2026-00002', party: 'عميل نقدي', category: '', amount: 20 },
      { kind: 'receipt', id: 5, date: D1, reference: 'RCV-2026-00005', party: 'تأجير المساحة', category: 'إيرادات أخرى', amount: 500 },
    ],
    row_count: 5,
    totals: { revenue: 500, expense: 1380 },
  },
};

function renderReports(options: { load?: LoadReport; user?: ReturnType<typeof admin>; voidOk?: boolean } = {}) {
  const handlers = {
    onCreateVoucher: resolves(true),
    onVoidVoucher: resolves(options.voidOk ?? true),
  };
  render(
    withQueries()(
      <ReportsCenterView
        lang="ar"
        currentUser={options.user ?? admin()}
        settings={SETTINGS}
        invoices={[]}
        products={[]}
        customers={[]}
        suppliers={[]}
        purchases={[]}
        movements={[]}
        vouchers={[]}
        onStockMovement={resolves(true)}
        onNotify={callback()}
        onLoadReport={options.load ?? fakeReports(REPORTS)}
        {...handlers}
      />
    )
  );
  for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
  return handlers;
}

const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
// The indicators come before the table, whose columns and totals may repeat their words.
const kpi = (label: string) => screen.getAllByText(label)[0].parentElement?.textContent ?? '';
const totalsRow = () => [...document.querySelectorAll('tr')].pop()?.textContent ?? '';
const row = (text: string) => screen.getByText(text).closest('tr')!;

describe('purchases and suppliers come from the server', () => {
  it('lists the purchases with their input VAT and what is still owed', async () => {
    renderReports();
    openReport('تقرير فواتير المشتريات وضريبة المدخلات');
    await screen.findByText('PO-2026-00104');
    expect(row('PO-2026-00104').textContent).toMatch(new RegExp(`${D2}.*مزرعة اللحوم.*180\\.00.*27\\.00.*207\\.00.*107\\.00`));
    expect(kpi('فواتير الشراء')).toContain('103');
    expect(kpi('ضريبة المدخلات (15%)')).toMatch(/101\.10/);
    expect(totalsRow()).toMatch(/الإجمالي.*674\.00.*101\.10.*775\.10.*160\.50/);
  });

  it('sums the purchases per supplier, and gives each supplier what is still owed', async () => {
    renderReports();
    openReport('تقرير المشتريات حسب المورد');
    await screen.findByText('مورد المشروبات');
    expect(row('مورد المشروبات').textContent).toMatch(/101.*404\.00.*60\.60.*464\.60.*0\.00/);
    fireEvent.click(screen.getByRole('button', { name: /دليل التقارير/ }));
    openReport('تقرير ذمم ومستحقات الموردين');
    await screen.findByText('مزرعة اللحوم');
    expect(row('مزرعة اللحوم').textContent).toMatch(/300000000000003.*2.*310\.50.*150\.00.*160\.50/);
    expect(kpi('المستحق (الذمم الدائنة)')).toMatch(/160\.50/);
  });
});

describe('vouchers come from the server, with their buttons', () => {
  it('lists a void voucher without its void button, and counts only the active ones', async () => {
    renderReports();
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00007');
    expect(row('PAY-2026-00007').textContent).toContain('ملغى — خطأ في المبلغ');
    expect(within(row('PAY-2026-00007')).queryByTitle('إلغاء السند')).toBeNull();
    expect(within(row('PAY-2026-00006')).getByTitle('إلغاء السند')).toBeTruthy();
    expect(row('PAY-2026-00006').textContent).toContain('بنك / تحويل');
    expect(kpi('عدد السندات')).toContain('2');
    expect(kpi('صافي السندات')).toMatch(/-700\.00/);
  });

  it('asks for the figures again once a voucher is voided', async () => {
    const load = fakeReports(REPORTS);
    vi.spyOn(window, 'prompt').mockReturnValue('دفعة مكررة');
    const { onVoidVoucher } = renderReports({ load });
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    const asked = load.asked.mock.calls.length;
    fireEvent.click(within(row('PAY-2026-00006')).getByTitle('إلغاء السند'));
    await waitFor(() => expect(onVoidVoucher).toHaveBeenCalledWith(6, 'دفعة مكررة'));
    await waitFor(() => expect(load.asked.mock.calls.length).toBeGreaterThan(asked));
  });

  it('asks for the figures again once a voucher is added, not when it was refused', async () => {
    const load = fakeReports(REPORTS);
    const { onCreateVoucher } = renderReports({ load });
    openReport('تقرير المصروفات التشغيلية');
    await screen.findByText('PAY-2026-00006');
    expect(row('PAY-2026-00006').textContent).toMatch(/إيجار.*المالك.*بنك.*1200\.00/);
    const asked = load.asked.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /إضافة سند قبض \/ صرف/ }));
    const dialog = screen.getByRole('dialog');
    const field = (label: string) => within(dialog).getByText(label).parentElement!.querySelector('input')!;
    fireEvent.change(field('الجهة / اسم المستفيد أو المسدد'), { target: { value: 'شركة الكهرباء' } });
    fireEvent.change(field('المبلغ (ر.س)'), { target: { value: '300' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ السند' }));
    await waitFor(() => expect(onCreateVoucher).toHaveBeenCalledWith(expect.objectContaining({ party_name: 'شركة الكهرباء', amount: 300 })));
    await waitFor(() => expect(load.asked.mock.calls.length).toBeGreaterThan(asked));
  });

  it('keeps the buttons from a user who may not manage vouchers', async () => {
    renderReports({ user: makeUser(['reports.view']) });
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    expect(screen.queryByTitle('إلغاء السند')).toBeNull();
    expect(screen.queryByRole('button', { name: /إضافة سند قبض \/ صرف/ })).toBeNull();
  });
});

describe('revenues and expenses', () => {
  it('shows a return as revenue taken back, so the lines add up to the totals', async () => {
    renderReports();
    openReport('تقرير الإيرادات والمصروفات التفصيلي');
    await screen.findByText('CN-2026-00001');
    expect(row('CN-2026-00001').textContent).toMatch(/مرتجع مبيعات.*-20\.00.*—/);
    expect(row('INV-2026-00002').textContent).toMatch(/إيراد مبيعات.*20\.00.*—/);
    expect(row('PAY-2026-00006').textContent).toMatch(/مصروف: إيجار.*—.*1200\.00/);
    expect(row('PO-2026-00104').textContent).toMatch(/مشتريات مخزون.*—.*180\.00/);
    expect(totalsRow()).toMatch(/الإجمالي.*500\.00.*1380\.00/);
    expect(kpi('صافي التدفق التشغيلي')).toMatch(/-880\.00/);
  });
});
