// @vitest-environment jsdom
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CategoriesPanel } from '../../src/features/inventory/CategoriesPanel.tsx';
import { ConfirmProvider, DataTable, FormField, KpiCard, Modal, MoneyInput, SearchInput, Tabs, Toast, useConfirm } from '../../src/ui/index.ts';
import { translations } from '../../src/i18n.ts';
import type { Category } from '../../shared/types.ts';
import { resolves } from './fixtures.ts';

// R4.4: the shared UI kit. Every pop-up window of the app is a Modal, and the
// questions before a delete or a credit note are the app's own dialog.

describe('Modal', () => {
  function Opener({ onClose = () => {} }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open
        </button>
        {open && (
          <Modal
            onClose={() => {
              onClose();
              setOpen(false);
            }}
          >
            <div>
              <h3>Edit product</h3>
              <input aria-label="name" />
              <button type="button">first</button>
              <button type="button">last</button>
            </div>
          </Modal>
        )}
      </>
    );
  }

  it('is a dialog named by its heading, takes the focus, and gives it back when Escape closes it', () => {
    const onClose = vi.fn<() => void>();
    render(<Opener onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'open' });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Edit product' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    // The window itself, not its field: no on-screen keyboard on the till.
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab inside the window', () => {
    render(<Opener />);
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    const dialog = screen.getByRole('dialog');
    const first = within(dialog).getByLabelText('name');
    const last = within(dialog).getByRole('button', { name: 'last' });

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('closes only the top window on Escape, and the page underneath does not see the key', () => {
    const outerClose = vi.fn<() => void>();
    const innerClose = vi.fn<() => void>();
    const pageKeys = vi.fn<(event: KeyboardEvent) => void>();
    window.addEventListener('keydown', pageKeys);
    function Stack() {
      const [inner, setInner] = useState(true);
      return (
        <Modal onClose={outerClose}>
          <h2>Invoice</h2>
          {inner && (
            <Modal
              onClose={() => {
                innerClose();
                setInner(false);
              }}
            >
              <h2>Sure?</h2>
            </Modal>
          )}
        </Modal>
      );
    }
    render(<Stack />);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Sure?' }));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(innerClose).toHaveBeenCalledTimes(1);
    expect(outerClose).not.toHaveBeenCalled();
    expect(pageKeys).not.toHaveBeenCalled(); // the till's Escape (leave full screen) stays quiet

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(outerClose).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', pageKeys);
  });
});

describe('the confirmation dialog', () => {
  function Asker({ onAnswer }: { onAnswer: (answer: boolean) => void }) {
    const confirm = useConfirm();
    return (
      <button
        type="button"
        onClick={async () => onAnswer(await confirm({ title: 'حذف التصنيف؟', message: 'لا يمكن التراجع', confirmLabel: 'حذف', tone: 'danger' }))}
      >
        ask
      </button>
    );
  }

  const ask = (onAnswer: (answer: boolean) => void) =>
    render(
      <ConfirmProvider lang="ar">
        <Asker onAnswer={onAnswer} />
      </ConfirmProvider>
    );

  it('asks in Arabic and answers yes once', async () => {
    const browser = vi.spyOn(window, 'confirm');
    const onAnswer = vi.fn<(answer: boolean) => void>();
    ask(onAnswer);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));

    const dialog = screen.getByRole('dialog', { name: 'حذف التصنيف؟' });
    expect(dialog.textContent).toContain('لا يمكن التراجع');
    expect(within(dialog).getByRole('button', { name: 'إلغاء' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'حذف' }));

    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(true));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(browser).not.toHaveBeenCalled();
  });

  it('answers no on "Cancel" and on Escape', async () => {
    const onAnswer = vi.fn<(answer: boolean) => void>();
    ask(onAnswer);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء' }));
    await waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(false));

    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(2));
    expect(onAnswer).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps an invoice number in Arabic in order and on one line', () => {
    function CreditAsker() {
      const confirm = useConfirm();
      const t = translations.ar;
      return (
        <button type="button" onClick={() => void confirm({ title: t.creditNoteTitle('INV-2026-00003'), confirmLabel: t.creditNoteConfirm })}>
          ask
        </button>
      );
    }
    render(
      <ConfirmProvider lang="ar">
        <CreditAsker />
      </ConfirmProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    const number = screen.getByRole('dialog').querySelector('bdi');
    expect(number?.textContent).toBe('INV-2026-00003');
    expect(number?.className).toContain('whitespace-nowrap');
    expect(screen.getByRole('heading').textContent).toBe('إصدار إشعار دائن (مرتجع) كامل للفاتورة INV-2026-00003؟');
  });

  it("falls back to the browser's question outside the app", async () => {
    const browser = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onAnswer = vi.fn<(answer: boolean) => void>();
    render(<Asker onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(browser).toHaveBeenCalledWith('حذف التصنيف؟\n\nلا يمكن التراجع');
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(false));
  });

  it('guards a real delete: nothing is deleted until the user says yes', async () => {
    const browser = vi.spyOn(window, 'confirm');
    const empty: Category = {
      id: 3,
      name_ar: 'حلويات',
      name_en: 'Sweets',
      sort_order: 1,
      product_count: 0,
      created_at: '2026-11-01T08:00:00.000Z',
      updated_at: '2026-11-01T08:00:00.000Z',
    };
    const onDeleteCategory = resolves(true);
    render(
      <ConfirmProvider lang="ar">
        <CategoriesPanel lang="ar" categories={[empty]} canManage onDeleteCategory={onDeleteCategory} />
      </ConfirmProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /حذف.*حلويات/ }));
    const dialog = screen.getByRole('dialog', { name: 'حذف التصنيف "حلويات"؟' });
    expect(onDeleteCategory).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'حذف' }));
    await waitFor(() => expect(onDeleteCategory).toHaveBeenCalledWith(3));
    expect(browser).not.toHaveBeenCalled();
  });
});

describe('the small controls', () => {
  it('Tabs mark the chosen tab and report a new choice', () => {
    const onChange = vi.fn<(value: string) => void>();
    render(
      <Tabs
        label="أقسام المبيعات"
        value="ledger"
        onChange={onChange}
        items={[
          { value: 'ledger', label: 'السجل' },
          { value: 'customers', label: 'العملاء' },
        ]}
      />
    );
    expect(screen.getByRole('tablist', { name: 'أقسام المبيعات' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'السجل' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'العملاء' }).getAttribute('aria-selected')).toBe('false');
    fireEvent.click(screen.getByRole('tab', { name: 'العملاء' }));
    expect(onChange).toHaveBeenCalledWith('customers');
  });

  it('FormField names its control and announces the error with it', () => {
    render(
      <FormField label="سعر البيع" error="السعر مطلوب">
        {(props) => <input {...props} />}
      </FormField>
    );
    const input = screen.getByLabelText('سعر البيع');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('السعر مطلوب');
  });

  it('MoneyInput opens the number keypad and hands back the typed text', () => {
    const onChange = vi.fn<(value: string) => void>();
    render(<MoneyInput aria-label="المبلغ" value="" onChange={onChange} currency="ر.س" />);
    const input = screen.getByLabelText('المبلغ');
    expect(input.getAttribute('inputmode')).toBe('decimal');
    expect(input.getAttribute('min')).toBe('0');
    fireEvent.change(input, { target: { value: '12.5' } });
    expect(onChange).toHaveBeenCalledWith('12.5');
    expect(screen.getByText('ر.س')).toBeTruthy();
  });

  it('SearchInput is named by its placeholder', () => {
    const onChange = vi.fn<(value: string) => void>();
    render(<SearchInput value="" onChange={onChange} placeholder="ابحث عن صنف" />);
    fireEvent.change(screen.getByLabelText('ابحث عن صنف'), { target: { value: 'شاي' } });
    expect(onChange).toHaveBeenCalledWith('شاي');
  });

  it('KpiCard shows its figure', () => {
    render(<KpiCard label="مبيعات اليوم" value="1,250.00" sub="12 فاتورة" tone="good" />);
    expect(screen.getByText('1,250.00')).toBeTruthy();
    expect(screen.getByText('12 فاتورة')).toBeTruthy();
  });

  it('Toast keeps one live region and makes an error an alert', () => {
    const { container, rerender } = render(<Toast toast={null} />);
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).not.toBeNull();
    rerender(<Toast toast={{ id: 1, text: 'تم الحفظ', tone: 'success' }} />);
    expect(region?.textContent).toBe('تم الحفظ');
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<Toast toast={{ id: 2, text: 'تعذّر الحفظ', tone: 'error' }} />);
    expect(screen.getByRole('alert').textContent).toBe('تعذّر الحفظ');
    expect(container.querySelector('[aria-live="polite"]')).toBe(region);
  });
});

describe('DataTable', () => {
  interface Row {
    id: number;
    name: string;
    total: string;
  }
  const columns = [
    { key: 'name', header: 'الصنف', cell: (r: Row) => r.name },
    { key: 'total', header: 'الإجمالي', cell: (r: Row) => r.total, align: 'end' as const },
  ];
  const rows: Row[] = [
    { id: 1, name: 'شاي', total: '5.00' },
    { id: 2, name: 'قهوة', total: '9.00' },
    { id: 3, name: 'كيك', total: '12.00' },
  ];

  it('says so when there is nothing to list', () => {
    render(<DataTable lang="ar" columns={columns} rows={[]} rowKey={(r) => r.id} emptyText="لا توجد أصناف" />);
    expect(screen.getByRole('columnheader', { name: 'الصنف' })).toBeTruthy();
    expect(screen.getByText('لا توجد أصناف')).toBeTruthy();
  });

  it('lists every row without a page size', () => {
    render(<DataTable lang="ar" columns={columns} rows={rows} rowKey={(r) => r.id} emptyText="-" caption="الأصناف" />);
    expect(screen.getByRole('table', { name: 'الأصناف' })).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(4); // the header and three rows
    expect(screen.queryByRole('button', { name: /التالي/ })).toBeNull();
  });

  it('pages the rows with the shared pagination', async () => {
    render(<DataTable lang="ar" columns={columns} rows={rows} rowKey={(r) => r.id} emptyText="-" pageSize={2} />);
    expect(screen.getByText('شاي')).toBeTruthy();
    expect(screen.queryByText('كيك')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /التالي/ }));
    });
    expect(screen.getByText('كيك')).toBeTruthy();
    expect(screen.queryByText('شاي')).toBeNull();
  });
});
