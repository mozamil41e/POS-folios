// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceReceiptModal } from '../../src/components/InvoiceReceiptModal.tsx';
import { ReportsCenterView } from '../../src/features/reports/ReportsCenterView.tsx';
import type { Invoice, OrganizationSettings, RawConsumptionRow } from '../../shared/types.ts';
import { INVOICE, SETTINGS, admin, callback, fakeReports, resolves, withQueries } from './fixtures.ts';

// One way to print (R4.6g, owner 2026-12-14). The till (Android Chrome with
// RawBT) prints the page, never a frame: it printed the on-screen receipt
// while a computer printed a second layout from a hidden frame, and a report
// printed blank there. Now what prints is drawn on a sheet under <body>, the
// page prints with only that sheet, and no font comes from Google.

afterEach(() => {
  vi.restoreAllMocks();
});

const stubPrint = () => vi.spyOn(window, 'print').mockImplementation(() => {});
const sheet = () => document.querySelector<HTMLElement>('body > .print-sheet');

function receipt(settings: Partial<OrganizationSettings> = {}, props: { autoPrint?: boolean; invoice?: Invoice } = {}) {
  return render(
    withQueries()(
      <InvoiceReceiptModal
        invoice={props.invoice ?? INVOICE}
        settings={{ ...SETTINGS, ...settings }}
        lang="ar"
        currentUser={admin()}
        autoPrint={props.autoPrint}
        onClose={callback()}
        onCreditNote={resolves(true)}
      />
    )
  );
}

describe('the receipt prints from its sheet', () => {
  it('prints the receipt the screen shows, word for word, with no print frame', async () => {
    const print = stubPrint();
    receipt({ public_link_enabled: 0 });
    expect(sheet()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /طباعة حرارية/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));

    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    expect(document.documentElement.classList.contains('has-print-sheet')).toBe(true);
    expect(sheet()?.getAttribute('aria-hidden')).toBe('true');
    expect(sheet()?.getAttribute('dir')).toBe('rtl');
    const paper = sheet()?.querySelector('.receipt-paper');
    // The wording of the owner's photo of 2026-12-14, the till's receipt.
    for (const words of ['طريقة الدفع:', 'الكمية', 'الإجمالي قبل الضريبة', 'الإجمالي شامل الضريبة', INVOICE.invoice_number, INVOICE.seller_name_ar]) {
      expect(paper?.textContent).toContain(words);
    }
    // The computer's other layout is gone.
    expect(paper?.textContent).not.toContain('الإجمالي المستحق');
    expect(paper?.textContent).toBe(document.getElementById('printable-invoice')?.textContent);
    // Only the screen's receipt keeps the id the public page's print rules use.
    expect(paper?.id).toBe('');
  });

  it('prints at the paper chosen, the settings first', async () => {
    stubPrint();
    receipt({ thermal_width_mm: 58 });
    fireEvent.click(screen.getByRole('button', { name: /طباعة حرارية/ }));
    await waitFor(() => expect(sheet()?.className).toContain('receipt-thermal58'));
    fireEvent.click(screen.getByRole('button', { name: 'A4' }));
    expect(sheet()?.className).toContain('receipt-a4');
    expect(sheet()?.className).not.toContain('receipt-thermal58');
  });

  it('waits for the QR before printing, so the paper has it', async () => {
    let qrAtPrint = false;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      qrAtPrint = Boolean(sheet()?.querySelector('img[src^="data:image/png"]'));
    });
    receipt({ public_link_enabled: 1 });
    fireEvent.click(screen.getByRole('button', { name: /طباعة حرارية/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(qrAtPrint).toBe(true);
    expect(sheet()?.textContent).toContain('امسح الرمز لعرض الفاتورة إلكترونياً');
  });

  it('shows "جاري التحضير..." until the print opens', async () => {
    const print = stubPrint();
    receipt({ public_link_enabled: 0 });
    fireEvent.click(screen.getByRole('button', { name: /طباعة حرارية/ }));
    expect((screen.getByRole('button', { name: /جاري التحضير/ }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect((screen.getByRole('button', { name: /طباعة حرارية/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('prints a new sale by itself once when the settings say so, from the same sheet', async () => {
    const print = stubPrint();
    const view = receipt({ public_link_enabled: 0 }, { autoPrint: true });
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(sheet()?.textContent).toContain(INVOICE.invoice_number);
    view.rerender(
      withQueries()(
        <InvoiceReceiptModal
          invoice={INVOICE}
          settings={{ ...SETTINGS, public_link_enabled: 0 }}
          lang="ar"
          currentUser={admin()}
          autoPrint
          onClose={callback()}
          onCreditNote={resolves(true)}
        />
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing behind once the receipt is closed', async () => {
    const print = stubPrint();
    const view = receipt({ public_link_enabled: 0 });
    fireEvent.click(screen.getByRole('button', { name: /طباعة حرارية/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    view.unmount();
    expect(sheet()).toBeNull();
    expect(document.documentElement.classList.contains('has-print-sheet')).toBe(false);
  });
});

describe('a report prints from its sheet', () => {
  // More rows than a page of the screen's table (10): the paper has them all.
  const rows: RawConsumptionRow[] = Array.from({ length: 12 }, (_, i) => ({
    product_id: i + 1,
    sku: `RAW-${String(i + 1).padStart(2, '0')}`,
    name_ar: `مادة ${i + 1}`,
    name_en: `Material ${i + 1}`,
    unit_ar: 'جم',
    unit_en: 'g',
    kind: 'raw',
    used: 100,
    returned: 0,
    net: 100,
    cost: 2,
  }));

  function openReport() {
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
          onLoadReport={fakeReports({ 'raw-consumption': { rows, row_count: rows.length, totals: { products: 12, cost: 24 } } })}
        />
      )
    );
    for (const header of screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')) fireEvent.click(header);
    fireEvent.click(screen.getByRole('button', { name: 'تقرير استهلاك المواد الخام' }));
  }

  it('prints every row with the head, the figures and the totals, with no print frame', async () => {
    const print = stubPrint();
    openReport();
    await screen.findByText('RAW-01');
    expect(screen.queryByText('RAW-12')).toBeNull(); // the screen shows a page of 10
    fireEvent.click(screen.getByRole('button', { name: /طباعة التقرير/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));

    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    const paper = sheet();
    expect(paper?.className).toContain('report-sheet');
    expect(paper?.querySelector('.report-store')?.textContent).toBe(SETTINGS.name_ar);
    expect(paper?.querySelector('.report-title')?.textContent).toBe('تقرير استهلاك المواد الخام');
    expect(paper?.textContent).toContain('الفترة:');
    expect(paper?.querySelectorAll('.report-kpi').length).toBeGreaterThan(0);
    const body = [...(paper?.querySelectorAll('tbody tr') ?? [])].map((tr) => tr.textContent);
    expect(body).toHaveLength(13); // 12 rows and the totals
    expect(body[11]).toContain('RAW-12');
    expect(body[12]).toMatch(/الإجمالي.*24\.00/);
    expect(paper?.querySelector('tbody tr:last-child')?.className).toBe('report-totals');
  });

  it('is no longer drawn once the report shown changes', async () => {
    const print = stubPrint();
    openReport();
    await screen.findByText('RAW-01');
    fireEvent.click(screen.getByRole('button', { name: /طباعة التقرير/ }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByPlaceholderText(/بحث/), { target: { value: 'RAW-03' } });
    expect(sheet()).toBeNull();
    expect(document.documentElement.classList.contains('has-print-sheet')).toBe(false);
  });
});
