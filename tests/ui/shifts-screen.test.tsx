// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { riyadhToday } from '../../shared/dates.ts';
import type { Shift, ShiftDetails, ShiftFigures, ShiftMovementKind } from '../../shared/types.ts';
import type { ShiftListPage, ShiftListQuery } from '../../src/features/shifts/actions.ts';
import { ShiftsView } from '../../src/features/shifts/ShiftsView.tsx';
import { SHIFT, withQueries } from './fixtures.ts';

// The shifts screen (owner, 2026-12-16; shifts.manage): the open shift with
// what the drawer should hold now and its withdrawal or deposit, every shift
// with its expected, counted and differences, and one shift's report, its
// movements and the manager's note.

afterEach(() => {
  vi.restoreAllMocks();
});

const FIGURES: ShiftFigures = {
  sales_count: 4,
  returns_count: 0,
  sales_total: 260,
  returns_total: 0,
  discount_total: 0,
  cash_sales: 170,
  cash_returns: 0,
  card_sales: 90,
  card_returns: 0,
  cash_receipts: 0,
  cash_payments: 0,
  withdrawals: 0,
  deposits: 0,
  expected_cash: 370,
  card_expected: 90,
};
const OPEN: Shift = { ...SHIFT, figures: FIGURES };
const SHORT: Shift = {
  ...SHIFT,
  id: 6,
  shift_number: 'SHF-2026-00006',
  status: 'closed',
  opened_by_name: 'سارة',
  closed_at: '2026-12-15T20:00:00.000Z',
  closed_by: 2,
  closed_by_name: 'سارة',
  counted_cash: 1960,
  cash_difference: -14,
  card_terminal_total: 250,
  card_difference: 10,
  notes: '',
  figures: { ...FIGURES, expected_cash: 1974, card_expected: 240 },
};
const BALANCED: Shift = { ...SHORT, id: 5, shift_number: 'SHF-2026-00005', counted_cash: 500, cash_difference: 0, card_terminal_total: null, card_difference: null, figures: { ...FIGURES, expected_cash: 500 } };

function renderScreen(options: { latest?: Shift[] } = {}) {
  const details: Record<number, ShiftDetails> = {
    7: { ...OPEN, movements: [{ id: 1, shift_id: 7, kind: 'withdrawal', amount: 100, reason: 'إيداع في البنك', created_at: '2026-12-16T15:00:00.000Z', created_by: 1, created_by_name: 'المدير' }] },
    6: { ...SHORT, movements: [] },
  };
  const loads = {
    loadShifts: vi.fn<(query: ShiftListQuery) => Promise<ShiftListPage | null>>(async (query) =>
      query.pageSize === 1 ? { rows: options.latest ?? [OPEN], total: 3 } : { rows: [OPEN, SHORT, BALANCED], total: 3 }
    ),
    loadShift: vi.fn<(id: number) => Promise<ShiftDetails | null>>(async (id) => details[id] ?? null),
    addCashMovement: vi.fn<(id: number, kind: ShiftMovementKind, amount: number, reason: string) => Promise<ShiftDetails | null>>(async (id) => details[id] ?? null),
    saveShiftNote: vi.fn<(id: number, notes: string) => Promise<ShiftDetails | null>>(async (id, notes) => {
      details[id] = { ...details[id], notes };
      return details[id];
    }),
  };
  render(withQueries()(<ShiftsView lang="ar" pageSize={10} paper="thermal58" restaurantName="مطعم الاختبار" {...loads} />));
  return loads;
}

const rowOf = (number: string) => screen.getByText(number, { selector: 'td bdi' }).closest('tr') as HTMLElement;

describe('the shifts screen', () => {
  it('shows the open shift with what the drawer should hold now', async () => {
    renderScreen();
    const current = await screen.findByRole('region', { name: 'الوردية المفتوحة الآن' });
    await waitFor(() => expect(within(current).getByText('النقد المتوقع الآن')).toBeTruthy());
    expect(within(current).getByText('النقد المتوقع الآن').parentElement?.textContent).toContain('370.00');
    expect(within(current).getByText('الشبكة حتى الآن').parentElement?.textContent).toContain('90.00');
    expect(within(current).getByText('فواتير البيع').parentElement?.textContent).toContain('4');
    expect(within(current).getByText('SHF-2026-00007')).toBeTruthy();
  });

  it('says when no shift is open: the latest one is closed', async () => {
    renderScreen({ latest: [SHORT] });
    expect(await screen.findByText('لا توجد وردية مفتوحة الآن. تُفتح من شاشة الكاشير.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'سحب / إيداع' })).toBeNull();
  });

  it('lists every shift with its expected, counted and differences, a shortage in red', async () => {
    renderScreen();
    await waitFor(() => expect(rowOf('SHF-2026-00006')).toBeTruthy());
    const short = rowOf('SHF-2026-00006');
    expect(short.textContent).toContain('1,974.00');
    expect(short.textContent).toContain('1,960.00');
    const shortage = within(short).getByText('عجز').parentElement as HTMLElement;
    expect(shortage.textContent).toBe('14.00 ر.س عجز');
    expect(shortage.className).toContain('text-red-600');
    expect(within(short).getByText('زيادة').parentElement?.textContent).toBe('10.00 ر.س زيادة');
    const balanced = rowOf('SHF-2026-00005');
    expect(within(balanced).getByText('مطابق').parentElement?.className).toContain('text-emerald-700');
    expect(within(rowOf('SHF-2026-00007')).getByText('مفتوحة')).toBeTruthy();
  });

  it('asks the server for the period chosen, back on the first page', async () => {
    const loads = renderScreen();
    await waitFor(() => expect(loads.loadShifts).toHaveBeenCalledWith({ page: 1, pageSize: 10 }));
    fireEvent.change(screen.getByLabelText('الفترة'), { target: { value: 'today' } });
    const today = riyadhToday();
    await waitFor(() => expect(loads.loadShifts).toHaveBeenCalledWith({ page: 1, pageSize: 10, from: today, to: today }));
  });

  it("opens a shift's report with its movements, and saves the manager's note", async () => {
    const loads = renderScreen();
    await waitFor(() => expect(rowOf('SHF-2026-00007')).toBeTruthy());
    fireEvent.click(within(rowOf('SHF-2026-00007')).getByRole('button', { name: 'التفاصيل' }));
    const details = await screen.findByRole('dialog', { name: /تقرير الوردية/ });
    expect(await within(details).findByText('إيداع في البنك')).toBeTruthy();
    expect(within(details).getByText('سحب').parentElement?.textContent).toContain('100.00');
    expect(within(details).getByText(/بواسطة المدير/)).toBeTruthy();
    expect(within(details).getByText('النقد المتوقع').parentElement?.textContent).toContain('370.00');

    const note = within(details).getByLabelText('ملاحظة المدير') as HTMLTextAreaElement;
    const save = within(details).getByRole('button', { name: 'حفظ الملاحظة' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(note, { target: { value: '  عجز بسبب فكّة  ' } });
    fireEvent.click(save);
    await waitFor(() => expect(loads.saveShiftNote).toHaveBeenCalledWith(7, 'عجز بسبب فكّة'));
    // The lists and the details are asked again.
    await waitFor(() => expect(loads.loadShift.mock.calls.length).toBeGreaterThan(1));
    expect(await within(details).findByText('عجز بسبب فكّة', { selector: 'p' })).toBeTruthy();
  });

  it('prints the report again on the roll the settings choose', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderScreen();
    await waitFor(() => expect(rowOf('SHF-2026-00006')).toBeTruthy());
    fireEvent.click(within(rowOf('SHF-2026-00006')).getByRole('button', { name: 'التفاصيل' }));
    const details = await screen.findByRole('dialog', { name: /تقرير الوردية/ });
    fireEvent.click(await within(details).findByRole('button', { name: 'طباعة' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const sheet = document.querySelector<HTMLElement>('body > .print-sheet');
    expect(sheet?.className).toContain('receipt-thermal58');
    expect(sheet?.textContent).toContain('SHF-2026-00006');
    expect(sheet?.textContent).toContain('14.00 ر.س عجز');
  });

  it('records a withdrawal from the open shift: the kind, amount and reason are required', async () => {
    const loads = renderScreen();
    fireEvent.click(await screen.findByRole('button', { name: 'سحب / إيداع' }));
    const form = screen.getByRole('dialog', { name: /سحب من الدرج أو إيداع فيه/ });
    fireEvent.click(within(form).getByRole('button', { name: 'حفظ' }));
    expect(within(form).getByText('اختر: سحب أو إيداع')).toBeTruthy();
    expect(within(form).getByText('اكتب مبلغاً أكبر من صفر')).toBeTruthy();
    expect(within(form).getByText('اكتب السبب')).toBeTruthy();
    expect(loads.addCashMovement).not.toHaveBeenCalled();

    fireEvent.click(within(form).getByRole('button', { name: 'سحب' }));
    fireEvent.change(within(form).getByLabelText('المبلغ'), { target: { value: '0' } });
    fireEvent.change(within(form).getByLabelText('السبب'), { target: { value: 'إيداع في البنك' } });
    fireEvent.click(within(form).getByRole('button', { name: 'حفظ' }));
    expect(within(form).getByText('اكتب مبلغاً أكبر من صفر')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('المبلغ'), { target: { value: '100' } });
    const before = loads.loadShifts.mock.calls.length;
    fireEvent.click(within(form).getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(loads.addCashMovement).toHaveBeenCalledWith(7, 'withdrawal', 100, 'إيداع في البنك'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(loads.loadShifts.mock.calls.length).toBeGreaterThan(before));
  });
});
