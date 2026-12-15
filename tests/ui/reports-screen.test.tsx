// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportsCenterView } from '../../src/features/reports/ReportsCenterView.tsx';
import type { LoadReport } from '../../src/features/reports/server-reports.ts';
import { riyadhDate, riyadhDateTime, riyadhToday } from '../../shared/dates.ts';
import type { Language, Product, ServerReports } from '../../shared/types.ts';
import { PRODUCT, SETTINGS, admin, callback, catchFiles, fakeReports, makeUser, resolves, withQueries } from './fixtures.ts';

// The reports screen as it is before its split (R6.3b, owner 2026-12-15):
// the directory, the period, the search, the three reports about the stock as
// it is now, the export, the voucher window and the print sheet, in Arabic
// and English. The split moves the screen into src/features/reports/ and must
// leave every line of this file true. Three things it showed were then put
// right (owner, 2026-12-15): the void column is titled "إلغاء", a report
// without a period prints when it was printed, and the low-stock share counts
// only the products that hold stock.

afterEach(() => {
  vi.restoreAllMocks();
});

const WATER: Product = { ...PRODUCT, id: 1, sku: 'WATER', name_ar: 'ماء', name_en: 'Water', kind: 'stocked', unit_ar: 'حبة', unit_en: 'Piece', cost_price: 0.833333, sell_price: 1, stock_qty: 70, min_stock_alert: 100 };
const MEAT: Product = { ...PRODUCT, id: 3, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', unit_ar: 'جم', unit_en: 'g', cost_price: 0.02, sell_price: 0, stock_qty: 4600, min_stock_alert: 0 };
const SKEWER: Product = { ...PRODUCT, id: 7, sku: 'SKEWER', name_ar: 'سيخ أقاشي', name_en: 'Skewer', kind: 'prepared', unit_ar: 'حبة', unit_en: 'Piece', cost_price: 3.395, sell_price: 15, stock_qty: 12, min_stock_alert: 20 };
const EMPTY: Product = { ...PRODUCT, id: 8, sku: 'COLA', name_ar: 'كولا', name_en: 'Cola', kind: 'stocked', cost_price: 1, sell_price: 3, stock_qty: 0, min_stock_alert: 5 };
const DISH: Product = { ...PRODUCT, id: 9, sku: 'DISH', kind: 'dish', stock_qty: 0 };
const STOCK = [WATER, MEAT, SKEWER, DISH];

const VOUCHERS: Partial<ServerReports> = {
  vouchers: {
    rows: [{ id: 6, voucher_number: 'PAY-2026-00006', voucher_date: '2026-11-21', voucher_type: 'payment', payment_channel: 'bank', party_name: 'المالك', category: 'إيجار', notes: '', amount: 1200, status: 'active', void_reason: '' }],
    row_count: 1,
    totals: { receipts: 0, payments: 1200, active: 1 },
  },
};

interface Options {
  lang?: Language;
  products?: Product[];
  load?: LoadReport;
  user?: ReturnType<typeof admin>;
  createVoucher?: (...args: unknown[]) => Promise<boolean>;
  voidOk?: boolean;
  openAll?: boolean;
}

function renderReports(options: Options = {}) {
  const handlers = {
    onCreateVoucher: vi.fn<(...args: unknown[]) => Promise<boolean>>(options.createVoucher ?? (async () => true)),
    onVoidVoucher: resolves(options.voidOk ?? true),
    onNotify: callback(),
  };
  render(
    withQueries()(
      <ReportsCenterView
        lang={options.lang ?? 'ar'}
        currentUser={options.user ?? admin()}
        settings={SETTINGS}
        products={options.products ?? STOCK}
        onRecordWaste={resolves(true)}
        onLoadReport={options.load ?? fakeReports(VOUCHERS)}
        {...handlers}
      />
    )
  );
  if (options.openAll !== false) for (const header of groupHeaders().filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
  return handlers;
}

const groupHeaders = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'));
const openReport = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const backToDirectory = (name: RegExp = /دليل التقارير/) => fireEvent.click(screen.getByRole('button', { name }));
const kpiCard = (label: string) => screen.getAllByText(label)[0].parentElement!;
const kpi = (label: string) => kpiCard(label).textContent ?? '';
const row = (text: string) => screen.getAllByText(text)[0].closest('tr')!;
const bodyRows = () => [...document.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
const headings = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const search = () => screen.getByPlaceholderText<HTMLInputElement>('بحث داخل التقرير...');
const dayFromToday = (days: number) => riyadhDate(new Date(Date.now() + days * 86_400_000));
const month = () => ({ from: `${riyadhToday().slice(0, 7)}-01`, to: riyadhToday() });
const stubPrint = () => vi.spyOn(window, 'print').mockImplementation(() => {});
const sheet = () => document.querySelector<HTMLElement>('body > .print-sheet');

describe('the directory', () => {
  // Owner, 2026-12-15: every group starts closed (the financial, items and
  // inventory & production groups opened by themselves before).
  it('lists eight groups with their counts, every one closed from the start', () => {
    renderReports({ openAll: false });
    expect(groupHeaders().map((h) => [h.textContent, h.getAttribute('aria-expanded')])).toEqual([
      ['التقارير المالية8 تقارير', 'false'],
      ['تقارير المصروفات والإيرادات2 تقارير', 'false'],
      ['تقارير الأصناف7 تقارير', 'false'],
      ['تقارير العملاء والموردين2 تقارير', 'false'],
      ['تقارير المبيعات2 تقارير', 'false'],
      ['تقارير المرتجعات2 تقارير', 'false'],
      ['تقارير المشتريات2 تقارير', 'false'],
      ['تقارير المخزون والإنتاج5 تقارير', 'false'],
    ]);
    expect(screen.queryByRole('button', { name: 'تقرير المبيعات اليومي' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'تقرير ميزان المراجعة' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'تقرير النواقص' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'تقرير تكلفة الإنتاج' })).toBeNull();
  });

  it('opens and closes a group, and keeps it so after a report', () => {
    renderReports({ openAll: false });
    fireEvent.click(groupHeaders()[4]);
    expect(groupHeaders()[4].getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'تقرير المبيعات اليومي' })).toBeTruthy();
    fireEvent.click(groupHeaders()[0]);
    expect(screen.getByRole('button', { name: 'تقرير ميزان المراجعة' })).toBeTruthy();
    fireEvent.click(groupHeaders()[0]);
    expect(screen.queryByRole('button', { name: 'تقرير ميزان المراجعة' })).toBeNull();
    fireEvent.click(groupHeaders()[2]);

    openReport('تقرير النواقص');
    expect(screen.getByRole('heading', { name: 'تقرير النواقص' })).toBeTruthy();
    expect(groupHeaders()).toHaveLength(0);
    backToDirectory();
    expect(screen.queryByRole('button', { name: 'تقرير ميزان المراجعة' })).toBeNull();
    expect(screen.getByRole('button', { name: 'تقرير المبيعات اليومي' })).toBeTruthy();
  });

  it('centres the last report of a group with an odd count', () => {
    renderReports();
    expect(screen.getByRole('button', { name: 'تقرير النواقص' }).className).toContain('md:col-span-2');
    expect(screen.getByRole('button', { name: 'تقرير جرد المخازن' }).className).not.toContain('md:col-span-2');
    expect(screen.getByRole('button', { name: 'تقرير سندات القبض والصرف' }).className).not.toContain('md:col-span-2');
    expect(screen.getByRole('button', { name: 'تقرير أصناف المشتريات' }).className).toContain('md:col-span-2');
  });

  it('empties the search for the next report, but keeps the period', async () => {
    const load = fakeReports();
    renderReports({ load });
    openReport('تقرير جرد المخازن');
    fireEvent.change(search(), { target: { value: 'لحم' } });
    backToDirectory();
    openReport('تقرير المبيعات اليومي');
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', month()));
    fireEvent.click(screen.getByRole('button', { name: 'الكل' }));
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', {}));
    backToDirectory();
    openReport('تقرير النواقص');
    expect(search().value).toBe('');
    backToDirectory();
    openReport('تقرير المبيعات حسب طرق الدفع');
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('payment-methods', {}));
  });
});

describe('the period', () => {
  it('asks for the last 7 days, this month, or the dates typed', async () => {
    const load = fakeReports();
    renderReports({ load });
    openReport('تقرير المبيعات اليومي');
    const today = riyadhToday();
    fireEvent.click(screen.getByRole('button', { name: '7 أيام' }));
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', { from: dayFromToday(-6), to: today }));
    fireEvent.click(screen.getByRole('button', { name: 'هذا الشهر' }));
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', month()));
    const [from, to] = document.querySelectorAll<HTMLInputElement>('input[type=date]');
    fireEvent.change(from, { target: { value: '2026-11-01' } });
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', { from: '2026-11-01', to: today }));
    fireEvent.change(to, { target: { value: '2026-11-30' } });
    await waitFor(() => expect(load.asked).toHaveBeenLastCalledWith('daily-sales', { from: '2026-11-01', to: '2026-11-30' }));
  });

  it('has no period, no product and no kind filter where the report has none', () => {
    renderReports();
    openReport('تقرير النواقص');
    expect(document.querySelectorAll('input[type=date]')).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'نوع الصنف' })).toBeNull();
    expect(screen.queryByDisplayValue('جميع الأصناف')).toBeNull();
    expect(search()).toBeTruthy();
  });
});

describe('the search and the pages', () => {
  it('keeps the rows whose code or names hold the words, whatever the case', () => {
    renderReports();
    openReport('تقرير جرد المخازن');
    fireEvent.change(search(), { target: { value: 'meat' } });
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0]).toContain('MEAT');
    // The totals stay those of every product counted, whatever the search keeps.
    expect(document.querySelector('tfoot')?.textContent).toMatch(/إجمالي جرد المخازن.*4682/);
  });

  it('says when nothing matches, with no totals', () => {
    renderReports();
    openReport('تقرير جرد المخازن');
    fireEvent.change(search(), { target: { value: 'zzz' } });
    expect(bodyRows()).toEqual(['لا توجد بيانات مطابقة للفترة أو البحث']);
    expect(document.querySelector('tfoot')).toBeNull();
  });

  it('goes back to the first page when the filter changes', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...WATER, id: 100 + i, sku: `P${String(i + 1).padStart(2, '0')}`, name_en: `Item ${i + 1}` }));
    renderReports({ products: many });
    openReport('تقرير جرد المخازن');
    expect(screen.getByText('P01')).toBeTruthy();
    expect(screen.queryByText('P11')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    expect(screen.getByText('P11')).toBeTruthy();
    expect(screen.queryByText('P01')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'أصناف مخزنية' }));
    expect(screen.getByText('P01')).toBeTruthy();
    expect(screen.queryByText('P11')).toBeNull();
  });
});

describe('the stock as it is now', () => {
  it('colours the last cell and the indicators by how short the stock is', () => {
    renderReports({ products: [...STOCK, EMPTY] });
    openReport('تقرير النواقص');
    const lastCell = (sku: string) => row(sku).querySelectorAll('td')[7];
    expect(lastCell('COLA').textContent).toBe('نفد المخزون');
    expect(lastCell('COLA').className).toContain('text-red-700');
    expect(lastCell('WATER').textContent).toBe('تحت حد الطلب');
    expect(lastCell('WATER').className).toContain('text-amber-700');
    expect(kpiCard('أصناف نافدة (0)').children[1].className).toContain('text-red-700');
    expect(kpi('أصناف نافدة (0)')).toContain('1');
    backToDirectory();
    openReport('تقرير جرد المخازن');
    expect(row('MEAT').querySelectorAll('td')[8].className).toContain('text-emerald-700');
  });

  it('suggests twice the alert less the stock, and counts the shortages against the products that hold stock', () => {
    renderReports();
    openReport('تقرير النواقص');
    expect(row('WATER').textContent).toMatch(/70.*100.*130/);
    expect(row('SKEWER').textContent).toMatch(/12.*20.*28/);
    // 130 × 0.833333 + 28 × 3.395 = 203.39
    expect(kpi('تكلفة إعادة التعبئة المقدرة')).toContain('203.39');
    // Two of the three products that hold stock: the dish has none to run short of.
    expect(kpi('نسبة الأصناف الحرجة')).toContain('66.7%');
    expect(kpi('أصناف تحت الحد الأدنى')).toContain('2');
  });

  it('gives no share when no product holds stock', () => {
    renderReports({ products: [DISH] });
    openReport('تقرير النواقص');
    expect(kpi('نسبة الأصناف الحرجة')).toContain('0%');
    expect(kpi('نسبة الأصناف الحرجة')).not.toContain('0.0%');
    expect(kpi('أصناف تحت الحد الأدنى')).toContain('0');
  });

  it('lists the products expiring within the days chosen, the nearest first', () => {
    const expiring = [
      { ...WATER, id: 21, sku: 'E-FAR', expiry_date: dayFromToday(200), stock_qty: 1, cost_price: 100 },
      { ...WATER, id: 22, sku: 'E-SOON', expiry_date: dayFromToday(45), stock_qty: 10, cost_price: 1.5 },
      { ...WATER, id: 23, sku: 'E-GONE', expiry_date: dayFromToday(-3), stock_qty: 2, cost_price: 5 },
      { ...WATER, id: 24, sku: 'E-CRIT', expiry_date: dayFromToday(7), stock_qty: 3, cost_price: 4 },
      { ...WATER, id: 25, sku: 'E-NONE', expiry_date: null },
      { ...DISH, id: 26, sku: 'E-DISH', expiry_date: dayFromToday(5) },
    ];
    renderReports({ products: expiring });
    openReport('تقرير أصناف قرب انتهاء صلاحيتها');
    expect(headings()).toEqual(['SKU', 'الصنف', 'تاريخ الانتهاء', 'الأيام المتبقية', 'الكمية بالمخزن', 'التكلفة المعرضة', 'الحالة']);
    expect(bodyRows().map((r) => r.slice(0, 6))).toEqual(['E-GONE', 'E-CRIT', 'E-SOON']);
    expect(Number(row('E-GONE').querySelectorAll('td')[3].textContent)).toBeLessThan(0);
    expect(row('E-GONE').textContent).toMatch(/10\.00منتهي الصلاحية$/);
    expect(row('E-CRIT').textContent).toMatch(/12\.00حرج جداً$/);
    expect(row('E-SOON').textContent).toMatch(/15\.00قريب الانتهاء$/);
    expect(kpi('أصناف قريبة الانتهاء')).toContain('3');
    expect(kpi('منتهية الصلاحية')).toContain('1');
    expect(kpiCard('منتهية الصلاحية').children[1].className).toContain('text-red-700');
    expect(kpi('حرج (أقل من 14 يوم)')).toContain('1');
    expect(kpi('قيمة المخزون المعرضة للتلف')).toContain('37.00');

    fireEvent.click(screen.getByRole('button', { name: 'خلال 30 يوم' }));
    expect(bodyRows().map((r) => r.slice(0, 6))).toEqual(['E-GONE', 'E-CRIT']);
    fireEvent.click(screen.getByRole('button', { name: 'خلال 60 يوم' }));
    expect(bodyRows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'كل الصلاحيات' }));
    expect(bodyRows().map((r) => r.slice(0, 5))).toEqual(['E-GON', 'E-CRI', 'E-SOO', 'E-FAR']);
    expect(row('E-FAR').textContent).toMatch(/100\.00قريب الانتهاء$/);
  });
});

describe('the export', () => {
  it('saves the rows shown, under the report and the day, and says so', async () => {
    const files = catchFiles();
    const { onNotify } = renderReports();
    openReport('تقرير النواقص');
    fireEvent.change(search(), { target: { value: 'water' } });
    fireEvent.click(screen.getByRole('button', { name: 'تصدير CSV' }));
    expect(onNotify).toHaveBeenCalledWith('تم تصدير التقرير بصيغة CSV');
    const link = vi.mocked(HTMLAnchorElement.prototype.click).mock.contexts.at(-1) as HTMLAnchorElement;
    expect(link.download).toBe(`rahmapoint-low_stock-${riyadhToday()}.csv`);
    const text = await files[0].text();
    expect(text).toContain('الكمية المقترحة');
    expect(text).toContain('WATER');
    expect(text).not.toContain('SKEWER');
  });
});

describe('the voucher window', () => {
  const openWindow = () => {
    fireEvent.click(screen.getByRole('button', { name: /إضافة سند قبض \/ صرف/ }));
    return screen.getByRole('dialog');
  };
  const field = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).parentElement!.querySelector<HTMLInputElement>('input, select')!;

  it('opens on a cash receipt dated today, sends what was typed, then empties the words and closes', async () => {
    const { onCreateVoucher } = renderReports();
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    let dialog = openWindow();
    expect(within(dialog).getByRole('heading', { name: 'تسجيل سند قبض أو صرف جديد' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'سند قبض (+)' }).className).toContain('bg-emerald-700');
    expect(within(dialog).getByRole('button', { name: 'سند صرف (-)' }).className).not.toContain('bg-emerald-700');
    expect(field(dialog, 'القناة').value).toBe('cash');
    expect(field(dialog, 'التاريخ').value).toBe(riyadhToday());
    expect(field(dialog, 'التاريخ').max).toBe(riyadhToday());

    fireEvent.click(within(dialog).getByRole('button', { name: 'سند صرف (-)' }));
    fireEvent.change(field(dialog, 'القناة'), { target: { value: 'bank' } });
    fireEvent.change(field(dialog, 'التاريخ'), { target: { value: '2026-12-01' } });
    fireEvent.change(field(dialog, 'الجهة / اسم المستفيد أو المسدد'), { target: { value: '  شركة الكهرباء  ' } });
    fireEvent.change(field(dialog, 'المبلغ (ر.س)'), { target: { value: '300' } });
    fireEvent.change(field(dialog, 'التصنيف'), { target: { value: ' كهرباء ' } });
    fireEvent.change(field(dialog, 'ملاحظات'), { target: { value: ' فاتورة نوفمبر ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ السند' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onCreateVoucher).toHaveBeenCalledWith({
      voucher_type: 'payment',
      payment_channel: 'bank',
      party_name: 'شركة الكهرباء',
      category: 'كهرباء',
      amount: 300,
      notes: 'فاتورة نوفمبر',
      voucher_date: '2026-12-01',
    });

    dialog = openWindow();
    expect(field(dialog, 'الجهة / اسم المستفيد أو المسدد').value).toBe('');
    expect(field(dialog, 'المبلغ (ر.س)').value).toBe('');
    expect(field(dialog, 'التصنيف').value).toBe('');
    expect(field(dialog, 'ملاحظات').value).toBe('');
    expect(within(dialog).getByRole('button', { name: 'سند صرف (-)' }).className).toContain('bg-emerald-700');
    expect(field(dialog, 'القناة').value).toBe('bank');
    expect(field(dialog, 'التاريخ').value).toBe('2026-12-01');
  });

  it('keeps what was typed when the voucher is refused, or the window closed', async () => {
    const { onCreateVoucher } = renderReports({ createVoucher: async () => false });
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    let dialog = openWindow();
    fireEvent.change(field(dialog, 'الجهة / اسم المستفيد أو المسدد'), { target: { value: 'فني' } });
    fireEvent.change(field(dialog, 'المبلغ (ر.س)'), { target: { value: '75' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ السند' }));
    await waitFor(() => expect(onCreateVoucher).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'حفظ السند' }).disabled).toBe(false));
    expect(field(dialog, 'الجهة / اسم المستفيد أو المسدد').value).toBe('فني');

    fireEvent.click(within(dialog).getByRole('button', { name: 'إلغاء' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    dialog = openWindow();
    expect(field(dialog, 'الجهة / اسم المستفيد أو المسدد').value).toBe('فني');
    expect(field(dialog, 'المبلغ (ر.س)').value).toBe('75');
  });

  it('sends nothing without a party or with no amount, and nothing twice while saving', async () => {
    let finish: (ok: boolean) => void = () => {};
    const { onCreateVoucher } = renderReports({ createVoucher: () => new Promise<boolean>((done) => (finish = done)) });
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    const dialog = openWindow();
    const form = dialog.querySelector('form')!;
    fireEvent.change(field(dialog, 'الجهة / اسم المستفيد أو المسدد'), { target: { value: '   ' } });
    fireEvent.change(field(dialog, 'المبلغ (ر.س)'), { target: { value: '300' } });
    fireEvent.submit(form);
    fireEvent.change(field(dialog, 'الجهة / اسم المستفيد أو المسدد'), { target: { value: 'فني' } });
    fireEvent.change(field(dialog, 'المبلغ (ر.س)'), { target: { value: '0' } });
    fireEvent.submit(form);
    expect(onCreateVoucher).not.toHaveBeenCalled();

    fireEvent.change(field(dialog, 'المبلغ (ر.س)'), { target: { value: '300' } });
    fireEvent.submit(form);
    const saving = await within(dialog).findByRole('button', { name: 'جاري الحفظ...' });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(form);
    expect(onCreateVoucher).toHaveBeenCalledTimes(1);
    finish(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('voiding a voucher', () => {
  const voidButton = () => within(row('PAY-2026-00006')).getByTitle('إلغاء السند');

  it('has its own column, and does nothing when the question is dismissed', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    const { onVoidVoucher, onNotify } = renderReports();
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    expect(screen.getByRole('columnheader', { name: 'إلغاء' })).toBeTruthy();
    fireEvent.click(voidButton());
    expect(window.prompt).toHaveBeenCalledWith('سبب إلغاء السند (مطلوب). السند الملغى يبقى ظاهراً ولا يدخل في أي مجموع.');
    expect(onVoidVoucher).not.toHaveBeenCalled();
    expect(onNotify).not.toHaveBeenCalled();
  });

  it('refuses a reason shorter than 3 letters, and sends a longer one trimmed', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue(' ab ');
    const { onVoidVoucher, onNotify } = renderReports();
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    fireEvent.click(voidButton());
    expect(onNotify).toHaveBeenCalledWith('يجب كتابة سبب الإلغاء (3 أحرف على الأقل)', 'error');
    expect(onVoidVoucher).not.toHaveBeenCalled();
    prompt.mockReturnValue('  دفعة مكررة  ');
    fireEvent.click(voidButton());
    await waitFor(() => expect(onVoidVoucher).toHaveBeenCalledWith(6, 'دفعة مكررة'));
  });

  it('asks for nothing again when the server refused it', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('دفعة مكررة');
    const load = fakeReports(VOUCHERS);
    const { onVoidVoucher } = renderReports({ load, voidOk: false });
    openReport('تقرير سندات القبض والصرف');
    await screen.findByText('PAY-2026-00006');
    const asked = load.asked.mock.calls.length;
    fireEvent.click(voidButton());
    await waitFor(() => expect(onVoidVoucher).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 0));
    expect(load.asked.mock.calls.length).toBe(asked);
  });
});

describe('the write buttons follow the permissions', () => {
  it('shows the waste button to who may adjust the stock, and the voucher button only on the voucher reports', async () => {
    renderReports();
    openReport('تقرير إهلاك منتجات');
    expect(await screen.findByRole('button', { name: /تسجيل تالف/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /إضافة سند قبض \/ صرف/ })).toBeNull();
    backToDirectory();
    openReport('تقرير جرد المخازن');
    expect(screen.queryByRole('button', { name: /تسجيل تالف/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /إضافة سند قبض \/ صرف/ })).toBeNull();
  });

  it('keeps the waste button from a user who may only read the reports', async () => {
    renderReports({ user: makeUser(['reports.view']) });
    openReport('تقرير إهلاك منتجات');
    await screen.findByRole('heading', { name: 'تقرير إهلاك منتجات' });
    expect(screen.queryByRole('button', { name: /تسجيل تالف/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'تصدير CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /طباعة التقرير/ })).toBeTruthy();
  });
});

describe('the print sheet', () => {
  it('heads the paper with the store, its VAT number, the report and the period', async () => {
    const print = stubPrint();
    renderReports();
    openReport('تقرير جرد المخازن');
    const before = riyadhDateTime(new Date().toISOString());
    fireEvent.click(screen.getByRole('button', { name: /طباعة التقرير/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const after = riyadhDateTime(new Date().toISOString());
    const paper = sheet()!;
    expect(paper.querySelector('.report-store')?.textContent).toBe(SETTINGS.name_ar);
    expect(paper.textContent).toContain(`الرقم الضريبي: ${SETTINGS.vat_number}`);
    expect(paper.querySelector('.report-title')?.textContent).toBe('تقرير جرد المخازن');
    // The stocktake has no period: the paper says when it was printed, Riyadh time (owner, 2026-12-15).
    const stamp = /^كما في: (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(paper.querySelector('.report-title')?.nextElementSibling?.textContent ?? '')?.[1] ?? '';
    expect(stamp >= before && stamp <= after).toBe(true);
    expect(paper.textContent).not.toContain('الفترة:');
    const cells = [...paper.querySelectorAll('tbody tr:first-child td')];
    expect(cells.map((c) => c.className)).toEqual(['text-start num', 'text-start', 'text-start', 'text-center', 'text-center', 'text-center num', 'text-end num', 'text-end num', 'text-center num']);
    expect(paper.querySelector('tbody tr:last-child')?.textContent).toMatch(/إجمالي جرد المخازن/);
  });

  it('writes the whole period when every date is chosen', async () => {
    const print = stubPrint();
    renderReports({ load: fakeReports() });
    openReport('تقرير المبيعات اليومي');
    fireEvent.click(screen.getByRole('button', { name: 'الكل' }));
    fireEvent.click(screen.getByRole('button', { name: /طباعة التقرير/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(sheet()?.textContent).toContain('الفترة: كامل الفترة');
  });

  it('says when it was printed for every report without a period, and the period for the others', async () => {
    const print = stubPrint();
    renderReports({ load: fakeReports() });
    const reports = ['تقرير أصناف قرب انتهاء صلاحيتها', 'تقرير النواقص', 'تقرير الميزانية'];
    for (const [index, name] of reports.entries()) {
      openReport(name);
      fireEvent.click(await screen.findByRole('button', { name: /طباعة التقرير/ }));
      await waitFor(() => expect(print).toHaveBeenCalledTimes(index + 1));
      expect(sheet()?.textContent).toMatch(/كما في: \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
      expect(sheet()?.textContent).not.toContain('الفترة:');
      backToDirectory();
    }
    openReport('تقرير المبيعات اليومي');
    fireEvent.click(screen.getByRole('button', { name: /طباعة التقرير/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(4));
    expect(sheet()?.textContent).toContain(`الفترة: ${month().from} → ${month().to}`);
    expect(sheet()?.textContent).not.toContain('كما في:');
  });
});

describe('in English', () => {
  it('names the groups, the buttons, the filters and the stock reports in English', async () => {
    const print = stubPrint();
    const files = catchFiles();
    const { onNotify } = renderReports({ lang: 'en', products: [...STOCK, EMPTY] });
    expect(groupHeaders()[0].textContent).toBe('Financial Reports8 reports');
    openReport('Warehouse Stocktake Report');
    expect(screen.getByRole('heading', { name: 'Warehouse Stocktake Report' })).toBeTruthy();
    expect(screen.getByText('Complete stocktake sheet with quantities, cost valuation, retail valuation, and expiry dates')).toBeTruthy();
    expect(headings()).toEqual(['SKU', 'Product', 'Category', 'Kind', 'Unit', 'Stock Qty', 'Cost', 'Cost Value', 'Expiry']);
    expect(row('MEAT').textContent).toMatch(/Meat.*Dishes.*Raw material.*g.*4600/);
    expect(document.querySelector('tfoot')?.textContent).toContain('Warehouse Totals');
    const kinds = screen.getByRole('group', { name: 'Product kind' });
    expect(within(kinds).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Stocked', 'Raw materials', 'Prepared']);
    expect(screen.getByPlaceholderText('Search report rows...')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(onNotify).toHaveBeenCalledWith('Report exported to CSV');
    expect(files).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Print Report/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(sheet()?.textContent).toContain(`VAT: ${SETTINGS.vat_number}`);
    expect(sheet()?.textContent).toMatch(/As of: \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    expect(sheet()?.textContent).not.toContain('Period:');
    fireEvent.change(screen.getByPlaceholderText('Search report rows...'), { target: { value: 'zzz' } });
    expect(bodyRows()).toEqual(['No matching records found']);

    backToDirectory(/All Reports/);
    openReport('Low Stock Shortages Report');
    expect(row('COLA').textContent).toContain('Out of Stock');
    expect(row('WATER').textContent).toContain('Low Stock');
    expect(kpi('Alert Ratio')).toContain('%');

    backToDirectory(/All Reports/);
    openReport('Products Nearing Expiry Report');
    expect(screen.getAllByRole('button').map((b) => b.textContent).filter((t) => t?.startsWith('Within') || t === 'All With Expiry')).toEqual([
      'Within 30d',
      'Within 60d',
      'Within 90d',
      'All With Expiry',
    ]);

    backToDirectory(/All Reports/);
    openReport('Daily Sales Summary');
    expect(screen.getByText('From:')).toBeTruthy();
    expect(screen.getByText('To:')).toBeTruthy();
    expect(['All', 'Today', '7 Days', 'Month'].map((name) => screen.getByRole('button', { name }).textContent)).toEqual(['All', 'Today', '7 Days', 'Month']);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    print.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Print Report/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(sheet()?.textContent).toContain('Period: All Dates');
  });

  it('words the voucher window and its void in English', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('x');
    const { onNotify } = renderReports({ lang: 'en' });
    openReport('Receipt & Payment Vouchers Report');
    await screen.findByText('PAY-2026-00006');
    expect(screen.getByRole('columnheader', { name: 'Void' })).toBeTruthy();
    fireEvent.click(within(row('PAY-2026-00006')).getByTitle('Void Voucher'));
    expect(prompt).toHaveBeenCalledWith('Reason for voiding this voucher (required). It stays listed but is excluded from all totals.');
    expect(onNotify).toHaveBeenCalledWith('Please enter a reason (at least 3 characters)', 'error');

    fireEvent.click(screen.getByRole('button', { name: /New Voucher/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Record New Receipt / Payment Voucher' })).toBeTruthy();
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent).filter(Boolean)).toEqual(['Receipt (+)', 'Payment (-)', 'Cancel', 'Save Voucher']);
    expect([...dialog.querySelectorAll('label')].map((l) => l.textContent)).toEqual(['Channel', 'Date', 'Party / Description', 'Amount (SAR)', 'Category', 'Notes']);
    expect([...dialog.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Cash Drawer', 'Bank Transfer']);
    expect(within(dialog).getByPlaceholderText('e.g. Store Rent / Cash Deposit')).toBeTruthy();
    expect(within(dialog).getByPlaceholderText('Operating Expense')).toBeTruthy();
  });
});
