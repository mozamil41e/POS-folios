// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosTerminalView } from '../../src/features/pos/PosTerminalView.tsx';
import type { TillShift } from '../../src/features/shifts/useTillShift.ts';
import { ConfirmProvider } from '../../src/ui/ConfirmDialog.tsx';
import type { Shift, ShiftDetails } from '../../shared/types.ts';
import { callback, cashier, CUSTOMER, PRODUCT, resolves, SHIFT } from './fixtures.ts';

// The drawer's shift at the till (owner, 2026-12-16, decisions 2 3 4 6): no
// payment without an open shift, the open window by itself when none is open,
// and the blind count: the cashier types what was counted before seeing what
// was expected, then gets the report with the differences, ready to print.

afterEach(() => {
  vi.restoreAllMocks();
});

/** The shift report as the server answers the close: float 200, cash sales 150, card 90; counted 330, terminal 95. */
const REPORT: ShiftDetails = {
  ...SHIFT,
  status: 'closed',
  closed_at: '2026-12-16T20:00:00.000Z',
  closed_by: 1,
  closed_by_name: 'Test User',
  counted_cash: 330,
  cash_difference: -20,
  card_terminal_total: 95,
  card_difference: 5,
  figures: {
    sales_count: 5,
    returns_count: 0,
    sales_total: 240,
    returns_total: 0,
    discount_total: 0,
    cash_sales: 150,
    cash_returns: 0,
    card_sales: 90,
    card_returns: 0,
    cash_receipts: 0,
    cash_payments: 0,
    withdrawals: 0,
    deposits: 0,
    expected_cash: 350,
    card_expected: 90,
  },
  movements: [],
};

interface Options {
  current?: Shift | null;
  canOperate?: boolean;
  checkout?: boolean;
  onOpen?: (openingFloat: number) => Promise<boolean>;
  onClose?: (shiftId: number, counted: number, terminal: number | null) => Promise<ShiftDetails | null>;
}

/** The till with a shift kept as App keeps it: the open shift after an opening, none after a close. */
function renderTill(options: Options = {}) {
  const calls = {
    onOpen: vi.fn<(openingFloat: number) => Promise<boolean>>(options.onOpen ?? (async () => true)),
    onClose: vi.fn<(shiftId: number, counted: number, terminal: number | null) => Promise<ShiftDetails | null>>(options.onClose ?? (async () => REPORT)),
    onReload: vi.fn<() => void>(),
    onCheckout: resolves(options.checkout ?? true),
  };
  function Till() {
    const [current, setCurrent] = useState<Shift | null>(options.current === undefined ? SHIFT : options.current);
    const shift: TillShift = {
      current,
      status: 'ready',
      canOperate: options.canOperate ?? true,
      onReload: calls.onReload,
      onOpen: async (openingFloat) => {
        const opened = await calls.onOpen(openingFloat);
        if (opened) setCurrent(SHIFT);
        return opened;
      },
      onClose: async (shiftId, counted, terminal) => {
        const report = await calls.onClose(shiftId, counted, terminal);
        if (report) setCurrent(null);
        return report;
      },
      paper: 'thermal80',
      restaurantName: 'مطعم الاختبار',
    };
    return (
      <ConfirmProvider lang="ar">
        <PosTerminalView
          lang="ar"
          currentUser={cashier()}
          products={[PRODUCT]}
          customers={[CUSTOMER]}
          heldCarts={[]}
          onCheckout={calls.onCheckout}
          onHoldCart={resolves(true)}
          onDeleteHeldCart={resolves(true)}
          onCreateCustomer={resolves(0)}
          onNotify={callback()}
          shift={shift}
        />
      </ConfirmProvider>
    );
  }
  render(<Till />);
  return calls;
}

const payCash = () => screen.getByRole('button', { name: 'دفع نقدي' }) as HTMLButtonElement;
const sell = () => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(PRODUCT.name_ar) }));
  fireEvent.click(screen.getByRole('button', { name: 'سفري' }));
};

describe('no sale without an open shift', () => {
  it('asks for the float by itself, refuses an empty or wrong one, and opens with 0', async () => {
    const calls = renderTill({ current: null });
    const form = screen.getByRole('dialog', { name: 'فتح وردية جديدة' });
    // Never a made-up float: the field starts empty and an empty one is refused.
    const float = within(form).getByLabelText('الفكّة الافتتاحية') as HTMLInputElement;
    expect(float.value).toBe('');
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    expect(within(form).getByText('اكتب الفكّة الموجودة في الدرج (0 إن لم توجد)')).toBeTruthy();
    fireEvent.change(float, { target: { value: '2000000' } });
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    expect(within(form).getByText('اكتب مبلغاً صحيحاً، صفراً أو أكثر')).toBeTruthy();
    expect(calls.onOpen).not.toHaveBeenCalled();

    fireEvent.change(float, { target: { value: '0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.onOpen).toHaveBeenCalledWith(0);
    expect(screen.getByText('الوردية ⁨SHF-2026-00007⁩')).toBeTruthy();
  });

  it('keeps the payment buttons off, with the reason, until a shift is opened from the bar', async () => {
    renderTill({ current: null });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'إلغاء' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('لا توجد وردية مفتوحة')).toBeTruthy();
    sell();
    expect(payCash().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'دفع شبكة' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('افتح وردية أولاً لتفعيل أزرار الدفع')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'فتح وردية' }));
    const form = screen.getByRole('dialog', { name: 'فتح وردية جديدة' });
    fireEvent.change(within(form).getByLabelText('الفكّة الافتتاحية'), { target: { value: '150.50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    await waitFor(() => expect(payCash().disabled).toBe(false));
    expect(screen.queryByText('افتح وردية أولاً لتفعيل أزرار الدفع')).toBeNull();
  });

  it('keeps the window and what was typed when the opening is refused', async () => {
    const calls = renderTill({ current: null, onOpen: async () => false });
    const form = screen.getByRole('dialog', { name: 'فتح وردية جديدة' });
    fireEvent.change(within(form).getByLabelText('الفكّة الافتتاحية'), { target: { value: '75' } });
    fireEvent.click(within(form).getByRole('button', { name: 'فتح وردية' }));
    await waitFor(() => expect(calls.onOpen).toHaveBeenCalledWith(75));
    expect(screen.getByRole('dialog', { name: 'فتح وردية جديدة' })).toBeTruthy();
    expect((within(form).getByLabelText('الفكّة الافتتاحية') as HTMLInputElement).value).toBe('75');
  });

  it('reads the shift again after a refused sale: it may have been closed on another device', async () => {
    const calls = renderTill({ checkout: false });
    sell();
    fireEvent.click(payCash());
    await waitFor(() => expect(calls.onCheckout).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(calls.onReload).toHaveBeenCalledTimes(1));
  });

  it('sells as before, and shows no bar, for a role without shifts.operate (the server decides)', async () => {
    const calls = renderTill({ current: null, canOperate: false });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('لا توجد وردية مفتوحة')).toBeNull();
    sell();
    fireEvent.click(payCash());
    await waitFor(() => expect(calls.onCheckout).toHaveBeenCalledTimes(1));
    expect(calls.onReload).not.toHaveBeenCalled();
  });
});

describe('the blind close', () => {
  it('shows the open shift, asks the count before anything expected, then the report with the differences', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const calls = renderTill();
    expect(screen.getByText('الوردية ⁨SHF-2026-00007⁩')).toBeTruthy();
    expect(screen.getByText(/فتحها Test User/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'إغلاق الوردية' }));
    const form = screen.getByRole('dialog', { name: /إغلاق الوردية/ });
    // Nothing expected before the count (decision 4).
    expect(screen.queryByText('النقد المتوقع')).toBeNull();
    expect(screen.queryByText(/350/)).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    expect(within(form).getByText('اكتب النقد الذي عددته في الدرج')).toBeTruthy();

    fireEvent.change(within(form).getByLabelText('النقد المعدود في الدرج'), { target: { value: '330' } });
    fireEvent.change(within(form).getByLabelText('مجموع جهاز مدى (اختياري)'), { target: { value: '95' } });
    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    // The confirmation keeps the number on one line (<bdi>), without the isolate marks.
    const confirm = await screen.findByRole('dialog', { name: 'إغلاق الوردية SHF-2026-00007؟' });
    expect(calls.onClose).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'إغلاق الوردية' }));

    const report = await screen.findByRole('dialog', { name: 'تقرير الوردية' });
    expect(calls.onClose).toHaveBeenCalledWith(SHIFT.id, 330, 95);
    const row = (label: string) => within(report).getByText(label).parentElement?.textContent ?? '';
    expect(row('النقد المتوقع')).toContain('350.00');
    expect(row('النقد المعدود')).toContain('330.00');
    expect(row('فرق النقد')).toContain('20.00 ر.س عجز');
    expect(row('الشبكة المتوقعة')).toContain('90.00');
    expect(row('فرق الشبكة')).toContain('5.00 ر.س زيادة');
    // The till has no shift now; the report stays until the cashier is done with it.
    expect(screen.getByText('لا توجد وردية مفتوحة')).toBeTruthy();

    fireEvent.click(within(report).getByRole('button', { name: 'طباعة' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const sheet = document.querySelector<HTMLElement>('body > .print-sheet');
    expect(sheet?.className).toContain('receipt-thermal80');
    expect(sheet?.textContent).toContain('SHF-2026-00007');
    expect(sheet?.textContent).toContain('مطعم الاختبار');
    expect(sheet?.textContent).toContain('طُبع:');

    fireEvent.click(within(report).getByRole('button', { name: 'تم' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // And the open window does not come up by itself after a close here.
    expect(screen.getByRole('button', { name: 'فتح وردية' })).toBeTruthy();
  });

  it('closes without the terminal total: the card difference is left out', async () => {
    const calls = renderTill({ onClose: async () => ({ ...REPORT, card_terminal_total: null, card_difference: null }) });
    fireEvent.click(screen.getByRole('button', { name: 'إغلاق الوردية' }));
    const form = screen.getByRole('dialog', { name: /إغلاق الوردية/ });
    fireEvent.change(within(form).getByLabelText('النقد المعدود في الدرج'), { target: { value: '350' } });
    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: /؟$/ })).getByRole('button', { name: 'إغلاق الوردية' }));
    const report = await screen.findByRole('dialog', { name: 'تقرير الوردية' });
    expect(calls.onClose).toHaveBeenCalledWith(SHIFT.id, 350, null);
    expect(within(report).getByText('مجموع جهاز مدى').parentElement?.textContent).toContain('لم يُكتب');
    expect(within(report).queryByText('فرق الشبكة')).toBeNull();
  });

  it('keeps the count typed when the close is refused, and changes nothing when the confirmation is declined', async () => {
    const calls = renderTill({ onClose: async () => null });
    fireEvent.click(screen.getByRole('button', { name: 'إغلاق الوردية' }));
    const form = screen.getByRole('dialog', { name: /إغلاق الوردية/ });
    const counted = within(form).getByLabelText('النقد المعدود في الدرج') as HTMLInputElement;
    fireEvent.change(counted, { target: { value: '120' } });
    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: /؟$/ })).getByRole('button', { name: 'إلغاء' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /؟$/ })).toBeNull());
    expect(calls.onClose).not.toHaveBeenCalled();

    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: /؟$/ })).getByRole('button', { name: 'إغلاق الوردية' }));
    await waitFor(() => expect(calls.onClose).toHaveBeenCalledWith(SHIFT.id, 120, null));
    expect(screen.getByRole('dialog', { name: /إغلاق الوردية/ })).toBeTruthy();
    expect(counted.value).toBe('120');
    expect(screen.getByText('الوردية ⁨SHF-2026-00007⁩')).toBeTruthy();
  });
});

// The midnight close (owner, 2026-12-20): the server marks the shift expired
// once its day is over while the settings' switch is on.
describe('the shift that ended at midnight', () => {
  it('turns the bar red, keeps the payment buttons off, and asks for a new shift right after the close', async () => {
    const calls = renderTill({ current: { ...SHIFT, expired: true } });
    expect(screen.getByRole('alert').textContent).toContain('انتهى يوم الوردية ⁨SHF-2026-00007⁩ عند منتصف الليل');
    sell();
    expect(payCash().disabled).toBe(true);
    expect(screen.getByText('أغلق وردية الأمس وافتح وردية جديدة لتفعيل أزرار الدفع')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'إغلاق الوردية' }));
    const form = screen.getByRole('dialog', { name: /إغلاق الوردية/ });
    fireEvent.change(within(form).getByLabelText('النقد المعدود في الدرج'), { target: { value: '330' } });
    fireEvent.click(within(form).getByRole('button', { name: 'إغلاق الوردية' }));
    const confirm = await screen.findByRole('dialog', { name: 'إغلاق الوردية SHF-2026-00007؟' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'إغلاق الوردية' }));
    const report = await screen.findByRole('dialog', { name: 'تقرير الوردية' });
    expect(calls.onClose).toHaveBeenCalledWith(SHIFT.id, 330, null);
    fireEvent.click(within(report).getByRole('button', { name: 'تم' }));

    // The new shift's window comes up by itself, unlike an ordinary close.
    const open = await screen.findByRole('dialog', { name: 'فتح وردية جديدة' });
    fireEvent.change(within(open).getByLabelText('الفكّة الافتتاحية'), { target: { value: '330' } });
    fireEvent.click(within(open).getByRole('button', { name: 'فتح وردية' }));
    await waitFor(() => expect(payCash().disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
