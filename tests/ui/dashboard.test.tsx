// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardView } from '../../src/features/dashboard/DashboardView.tsx';
import { addDays, averageSale, changeOf, everyDay, everyHour, previousOf, sharesOf, tickLabel, ticksFor, trendOf } from '../../src/features/dashboard/figures.ts';
import { rangeOf } from '../../src/features/dashboard/periods.ts';
import { riyadhToday } from '../../shared/dates.ts';
import type { ReportRange } from '../../shared/schemas/reports.ts';
import type { SalesSummary } from '../../shared/types.ts';
// Imported for its afterEach(cleanup): Vitest globals are off.
import './fixtures.ts';

// The dashboard (owner, 2026-12-06): the sales summary computed by the server
// (R6.1, moved here from the reports screen), its figures against the period
// before (option 3a), the 30 days ending with the period, the sales by hour
// (option 2a), cash against card, and the best sellers.

const SUMMARY: SalesSummary = {
  from: '2026-11-20',
  to: '2026-11-21',
  sales: { count: 107, total: 2478, discount: 6, vat: 323.22, net: 2154.78 },
  returns: { count: 1, total: 23, vat: 3, net: 20 },
  after_returns: { total: 2455, vat: 320.22, net: 2134.78 },
  payments: { cash: 2407, card: 48 },
  profit: { cost: 961, gross_profit: 1173.78 },
  purchases: { count: 1, net: 40, vat: 6, total: 46, unpaid: 46 },
  vouchers: { receipts: 100, payments: 50 },
  vat_due: 314.22,
  top_items: [
    { product_id: 1, name_ar: 'شاورما', name_en: 'Shawarma', qty: 105, total: 2415 },
    { product_id: 2, name_ar: 'عصير', name_en: 'Juice', qty: 4, total: 46 },
  ],
  days: [{ date: '2026-11-20', invoices: 105, sales: 2415, returns: 0, net: 2415 }],
  hours: [
    { hour: 12, invoices: 99, sales: 2277 },
    { hour: 18, invoices: 8, sales: 201 },
  ],
};

const today = riyadhToday();
const yesterday = addDays(today, -1);
const key = (range: ReportRange) => `${range.from}|${range.to}`;

/**
 * Yesterday, as the period before today: net sales 2,000.00 (today +23%),
 * 100 invoices (+7%), an average of 20.46 (today 23.16, +13%), returns 46.00
 * (today -50%, good news), no VAT due (nothing to compare), profit 839.13 (+40%).
 */
const YESTERDAY: Partial<SalesSummary> = {
  sales: { count: 100, total: 2046, discount: 0, vat: 266.87, net: 1779.13 },
  returns: { count: 2, total: 46, vat: 6, net: 40 },
  after_returns: { total: 2000, vat: 260.87, net: 1739.13 },
  vat_due: 0,
  profit: { cost: 900, gross_profit: 839.13 },
};
/** The 30 days ending today: only yesterday and today sold. */
const TREND: Partial<SalesSummary> = {
  days: [
    { date: yesterday, invoices: 100, sales: 2046, returns: 46, net: 2000 },
    { date: today, invoices: 107, sales: 2478, returns: 23, net: 2455 },
  ],
};

/** The server: the summary of any period, with what `periods` gives some of them. */
function fakeServer(periods: Record<string, Partial<SalesSummary> | null> = {}) {
  return vi.fn<(range: ReportRange) => Promise<SalesSummary | null>>(async (range) => {
    const own = periods[key(range)];
    if (own === null) return null;
    return { ...SUMMARY, from: range.from, to: range.to, ...own };
  });
}
const TODAY_AND_AROUND = { [key({ from: yesterday, to: yesterday })]: YESTERDAY, [key(trendOf({ from: today, to: today }))]: TREND };

function renderDashboard(load = fakeServer(TODAY_AND_AROUND)) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DashboardView pageSize={10} onLoad={load} />
    </QueryClientProvider>
  );
  return load;
}

const figure = (name: string) => screen.getByRole('figure', { name });
/** A chart's marks: its buttons, less the switch to its table. */
const marks = (name: string) => within(figure(name)).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === null);
const tile = (label: string) => screen.getByText(label, { selector: 'div' }).parentElement!;
const details = () => screen.getByRole('region', { name: 'ملخص المبيعات' });
const line = (title: string, label: string) => {
  const box = within(details()).getByRole('heading', { name: title }).parentElement!;
  return within(box).getByText(label).parentElement!.textContent ?? '';
};

describe('the periods', () => {
  it('are Riyadh days ending today; the week starts on Sunday', () => {
    // 2026-12-03 is a Thursday.
    expect(rangeOf('today', '2026-12-03')).toEqual({ from: '2026-12-03', to: '2026-12-03' });
    expect(rangeOf('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(rangeOf('week', '2026-12-03')).toEqual({ from: '2026-11-29', to: '2026-12-03' });
    expect(rangeOf('week', '2026-11-29')).toEqual({ from: '2026-11-29', to: '2026-11-29' });
    expect(rangeOf('month', '2026-12-03')).toEqual({ from: '2026-12-01', to: '2026-12-03' });
  });

  it('are compared with yesterday, the same days of the week or month before, or as many days before', () => {
    expect(previousOf('today', { from: '2026-12-06', to: '2026-12-06' })).toEqual({ from: '2026-12-05', to: '2026-12-05' });
    expect(previousOf('yesterday', { from: '2026-12-01', to: '2026-12-01' })).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(previousOf('week', { from: '2026-11-29', to: '2026-12-03' })).toEqual({ from: '2026-11-22', to: '2026-11-26' });
    expect(previousOf('month', { from: '2026-12-01', to: '2026-12-06' })).toEqual({ from: '2026-11-01', to: '2026-11-06' });
    // A shorter month ends on its own last day; January goes back a year.
    expect(previousOf('month', { from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousOf('month', { from: '2027-01-01', to: '2027-01-05' })).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    expect(previousOf('custom', { from: '2026-11-10', to: '2026-11-20' })).toEqual({ from: '2026-10-30', to: '2026-11-09' });
  });

  it('end the daily chart: the 30 days to the period’s last day, a day without sales as zeros', () => {
    const range = trendOf({ from: '2026-12-01', to: '2026-12-06' });
    expect(range).toEqual({ from: '2026-11-07', to: '2026-12-06' });
    const days = everyDay([{ date: '2026-12-01', invoices: 3, sales: 69, returns: 0, net: 69 }], range);
    expect(days).toHaveLength(30);
    expect(days[0]).toEqual({ date: '2026-11-07', invoices: 0, sales: 0, returns: 0, net: 0 });
    expect(days.find((d) => d.date === '2026-12-01')?.net).toBe(69);
    const hours = everyHour([{ hour: 13, invoices: 2, sales: 46 }]);
    expect(hours).toHaveLength(24);
    expect(hours[13]).toEqual({ hour: 13, invoices: 2, sales: 46 });
    expect(hours[0]).toEqual({ hour: 0, invoices: 0, sales: 0 });
  });
});

describe('the figures of the charts', () => {
  it('change in whole percent, from a negative figure too, and never from zero', () => {
    expect(changeOf(2455, 2000)).toBe(23);
    expect(changeOf(23, 46)).toBe(-50);
    expect(changeOf(-50, -100)).toBe(50);
    expect(changeOf(314.22, 0)).toBeNull();
    expect(changeOf(0, 0)).toBeNull();
  });

  it('average a sale with its VAT, and split a whole into shares adding up to 100', () => {
    expect(averageSale(SUMMARY)).toBe(23.16);
    expect(averageSale({ ...SUMMARY, sales: { ...SUMMARY.sales, count: 0, total: 0 } })).toBe(0);
    expect(sharesOf([2407, 48])).toEqual([98, 2]);
    expect(sharesOf([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sharesOf([0, 0])).toEqual([0, 0]);
  });

  it('step the value axis at round numbers, zero included, in full or compact', () => {
    expect(ticksFor(0, 2415)).toEqual([0, 1000, 2000, 3000]);
    expect(ticksFor(-23, 40)).toEqual([-40, -20, 0, 20, 40]);
    expect(ticksFor(0, 0)).toEqual([0]);
    expect(tickLabel(2000, 3000)).toBe('2,000');
    expect(tickLabel(20000, 30000)).toBe('20K');
    expect(tickLabel(1_500_000, 2_000_000)).toBe('1.5M');
  });
});

describe('the dashboard', () => {
  it("opens on today's figures, each against yesterday's", async () => {
    const load = renderDashboard();
    await waitFor(() => expect(load).toHaveBeenCalledWith({ from: today, to: today }));
    expect(load).toHaveBeenCalledWith({ from: yesterday, to: yesterday });
    expect(load).toHaveBeenCalledWith(trendOf({ from: today, to: today }));
    expect(within(screen.getByRole('group', { name: 'الفترة' })).getByRole('button', { name: 'اليوم' }).getAttribute('aria-pressed')).toBe('true');

    await screen.findByText('صافي المبيعات بعد المرتجعات', { selector: 'div' });
    await waitFor(() => expect(tile('صافي المبيعات بعد المرتجعات').textContent).toContain('+23%'));
    expect(tile('صافي المبيعات بعد المرتجعات').textContent).toContain('2,455.00');
    expect(tile('صافي المبيعات بعد المرتجعات').textContent).toContain('عن أمس');
    expect(tile('عدد الفواتير').textContent).toContain('+7%');
    expect(tile('متوسط الفاتورة').textContent).toContain('23.16');
    expect(tile('متوسط الفاتورة').textContent).toContain('+13%');
    expect(tile('مجمل الربح').textContent).toContain('+40%');
    // VAT due was nothing yesterday: no percentage.
    expect(tile('الضريبة المستحقة (تقريبية)').textContent).toContain('لا أرقام للمقارنة في الفترة السابقة');
  });

  it('tells good news from bad: sales up in green, returns down in green too', async () => {
    renderDashboard();
    await waitFor(() => expect(tile('المرتجعات').textContent).toContain('-50%'));
    const returnsDelta = within(tile('المرتجعات')).getByText('-50%').closest('p')!;
    expect(returnsDelta.className).toContain('text-emerald-700');
    expect(within(tile('المرتجعات')).getByText('1 إشعار دائن')).toBeTruthy();
    const salesDelta = within(tile('صافي المبيعات بعد المرتجعات')).getByText('+23%').closest('p')!;
    expect(salesDelta.className).toContain('text-emerald-700');
    expect(within(tile('المرتجعات')).getByText('-50%').closest('p')!.querySelector('svg')).not.toBeNull();
  });

  it('compares the month so far with the same days of the month before, and asks for dates typed in', async () => {
    const load = renderDashboard();
    fireEvent.click(screen.getByRole('button', { name: 'هذا الشهر' }));
    const month = rangeOf('month', today);
    await waitFor(() => expect(load).toHaveBeenCalledWith(month));
    expect(load).toHaveBeenCalledWith(previousOf('month', month));
    expect(load).toHaveBeenCalledWith(trendOf(month));
    expect(await screen.findAllByText('عن نفس الأيام من الشهر الماضي')).not.toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'فترة محددة' }));
    fireEvent.change(screen.getByLabelText('من تاريخ'), { target: { value: '2026-11-20' } });
    fireEvent.change(screen.getByLabelText('إلى تاريخ'), { target: { value: '2026-11-21' } });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ from: '2026-11-20', to: '2026-11-21' }));
    expect(load).toHaveBeenCalledWith({ from: '2026-11-18', to: '2026-11-19' });
  });

  it('never asks for a period that ends before it starts', async () => {
    const load = renderDashboard();
    fireEvent.click(screen.getByRole('button', { name: 'فترة محددة' }));
    fireEvent.change(screen.getByLabelText('من تاريخ'), { target: { value: '2026-11-25' } });
    fireEvent.change(screen.getByLabelText('إلى تاريخ'), { target: { value: '2026-11-20' } });
    expect(await screen.findByText('تاريخ البداية بعد تاريخ النهاية')).toBeTruthy();
    expect(load).not.toHaveBeenCalledWith({ from: '2026-11-25', to: '2026-11-20' });
  });

  it('says so when it could not load, and tries again on request', async () => {
    const load = renderDashboard(fakeServer({ [key({ from: today, to: today })]: null }));
    fireEvent.click(await screen.findByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(load.mock.calls.filter(([range]) => key(range) === key({ from: today, to: today }))).toHaveLength(2));
  });

  it('leaves the profit out when the server does not send it', async () => {
    const { profit: _profit, ...noProfit } = SUMMARY;
    renderDashboard(vi.fn<(range: ReportRange) => Promise<SalesSummary | null>>(async (range) => ({ ...noProfit, from: range.from, to: range.to })));
    await screen.findByText('صافي المبيعات بعد المرتجعات', { selector: 'div' });
    expect(screen.queryByText('مجمل الربح')).toBeNull();
  });

  it('keeps the summary’s statements below the charts', async () => {
    renderDashboard();
    await screen.findByText('صافي المبيعات بعد المرتجعات', { selector: 'div' });
    expect(line('المبيعات', 'الخصومات')).toContain('6.00');
    expect(line('طرق الدفع بعد المرتجعات', 'نقدي')).toContain('2,407.00');
    expect(line('الضريبة', 'الضريبة المستحقة (تقريبية)')).toContain('314.22');
    expect(line('الربح', 'مجمل الربح')).toContain('1,173.78');
  });
});

describe('the charts', () => {
  it('draw the net sales of the 30 days ending today, today in the series colour', async () => {
    renderDashboard();
    await waitFor(() => expect(marks('صافي المبيعات اليومية')).toHaveLength(30));
    const columns = marks('صافي المبيعات اليومية');
    const todays = columns.at(-1)!;
    expect(todays.getAttribute('aria-label')).toContain(today);
    expect(todays.getAttribute('aria-label')).toContain('2,455.00');
    expect(todays.querySelector('span')!.className).toContain('bg-[#257de0]');
    expect(columns.at(-2)!.querySelector('span')!.className).toContain('bg-slate-300');
    // The key says which colour is the period.
    expect(within(figure('صافي المبيعات اليومية')).getByText('الفترة المختارة')).toBeTruthy();

    // A touch shows the day's figures.
    fireEvent.click(todays);
    const tip = within(figure('صافي المبيعات اليومية')).getByRole('tooltip');
    expect(tip.textContent).toContain('2,478.00');
    expect(tip.textContent).toContain('107');
  });

  it('give every chart its table', async () => {
    renderDashboard();
    await waitFor(() => expect(marks('صافي المبيعات اليومية')).toHaveLength(30));
    fireEvent.click(within(figure('صافي المبيعات اليومية')).getByRole('button', { name: 'عرض كجدول' }));
    const rows = within(figure('صافي المبيعات اليومية')).getAllByRole('row');
    expect(rows).toHaveLength(31);
    expect(rows.at(-1)!.textContent).toContain('2,455.00');

    fireEvent.click(within(figure('المبيعات حسب الساعة')).getByRole('button', { name: 'عرض كجدول' }));
    const hours = within(figure('المبيعات حسب الساعة')).getAllByRole('row');
    expect(hours.map((r) => r.textContent)).toEqual([expect.stringContaining('الساعة'), expect.stringContaining('12:00 – 13:00'), expect.stringContaining('18:00 – 19:00')]);
    expect(hours[1].textContent).toContain('2,277.00');
  });

  it('draw the 24 hours, and the hours of a sale', async () => {
    renderDashboard();
    await waitFor(() => expect(marks('المبيعات حسب الساعة')).toHaveLength(24));
    const noon = marks('المبيعات حسب الساعة')[12];
    expect(noon.getAttribute('aria-label')).toContain('12:00 – 13:00');
    expect(noon.getAttribute('aria-label')).toContain('2,277.00');
    expect(marks('المبيعات حسب الساعة')[3].getAttribute('aria-label')).toContain('0.00');
  });

  it('split cash and card: the share on the part that has room, every amount in the key', async () => {
    renderDashboard();
    await waitFor(() => expect(marks('نقدي مقابل شبكة')).toHaveLength(2));
    const [cash, card] = marks('نقدي مقابل شبكة');
    expect(cash.textContent).toBe('98%');
    expect(card.textContent).toBe('');
    expect(card.getAttribute('aria-label')).toBe('مدى / شبكة: 48.00 ر.س، النسبة 2%');
    const legend = within(figure('نقدي مقابل شبكة')).getAllByRole('listitem').map((li) => li.textContent);
    expect(legend).toEqual(['نقدي2,407.00 ر.س', 'مدى / شبكة2%48.00 ر.س']);
  });

  it('say there is nothing to split when the returns took a part below zero', async () => {
    renderDashboard(fakeServer({ ...TODAY_AND_AROUND, [key({ from: today, to: today })]: { payments: { cash: -23, card: 48 } } }));
    expect(await within(await screen.findByRole('figure', { name: 'نقدي مقابل شبكة' })).findByText('لا مدفوعات في هذه الفترة.')).toBeTruthy();
  });

  it('rank the best sellers by quantity, the amount on touch', async () => {
    renderDashboard();
    await waitFor(() => expect(marks('الأكثر مبيعاً')).toHaveLength(2));
    const [first, second] = marks('الأكثر مبيعاً');
    expect(first.textContent).toBe('شاورما105');
    expect(second.textContent).toBe('عصير4');
    fireEvent.focus(first);
    expect(within(figure('الأكثر مبيعاً')).getByRole('tooltip').textContent).toContain('2,415.00');
  });
});
