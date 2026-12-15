// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render as renderPlain, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvoiceReceiptModal } from '../../src/components/InvoiceReceiptModal.tsx';
import { PublicInvoicePage } from '../../src/components/PublicInvoicePage.tsx';
import type { Invoice, OrganizationSettings } from '../../shared/types.ts';
import { admin, callback, INVOICE, resolves, SETTINGS } from './fixtures.ts';

// What the receipt shows (owner, 2026-12-12, options 3 and 4a), and the thermal
// print in solid black (the owner's photo of a faint receipt, same day). Since
// R4.6g (2026-12-14) the paper is the on-screen receipt on its print sheet.

const render = (ui: ReactElement) =>
  renderPlain(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const ALL_OFF = { print_vat_number: 0, print_cr_number: 0, print_address: 0, print_name_en: 0, print_cashier: 0 };

const receipt = (settings: Partial<OrganizationSettings>, invoice: Invoice = INVOICE) =>
  render(
    <InvoiceReceiptModal
      invoice={invoice}
      settings={{ ...SETTINGS, ...settings }}
      lang="en"
      currentUser={admin()}
      onClose={callback()}
      onCreditNote={resolves(true)}
    />
  );

afterEach(() => {
  vi.restoreAllMocks();
});

/** What prints: the print sheet once the page's print was asked for (stubbed here). */
async function printedPage() {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: /Thermal Print/ }));
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  const sheet = document.querySelector<HTMLElement>('body > .print-sheet');
  expect(sheet?.textContent).toContain(INVOICE.invoice_number);
  return sheet?.outerHTML ?? '';
}

describe('the receipt follows the settings', () => {
  it('shows every line, the link and the QR by default', () => {
    receipt({});
    expect(screen.getByText(INVOICE.seller_name_en)).toBeTruthy();
    expect(screen.getByText(new RegExp(INVOICE.seller_street_ar))).toBeTruthy();
    expect(screen.getByText(/VAT ID:/)).toBeTruthy();
    expect(screen.getByText(/CR:/)).toBeTruthy();
    expect(screen.getByText('Cashier:')).toBeTruthy();
    expect(screen.getByText('Public QR URL:')).toBeTruthy();
    expect(screen.getByText('Scan QR to view digital invoice')).toBeTruthy();
  });

  it('leaves out each line turned off, the restaurant name and the totals kept', () => {
    receipt(ALL_OFF);
    expect(screen.getByText(INVOICE.seller_name_ar)).toBeTruthy();
    expect(screen.getByText(INVOICE.invoice_number)).toBeTruthy();
    expect(screen.queryByText(INVOICE.seller_name_en)).toBeNull();
    expect(screen.queryByText(new RegExp(INVOICE.seller_street_ar))).toBeNull();
    expect(screen.queryByText(/VAT ID:/)).toBeNull();
    expect(screen.queryByText(/CR:/)).toBeNull();
    expect(screen.queryByText('Cashier:')).toBeNull();
    // The link is a switch of its own.
    expect(screen.getByText('Public QR URL:')).toBeTruthy();
  });

  it('has no QR, no link and no copy button once the public link is off', () => {
    receipt({ public_link_enabled: 0 });
    expect(screen.queryByText('Public QR URL:')).toBeNull();
    expect(screen.queryByText('Scan QR to view digital invoice')).toBeNull();
    expect(screen.queryByRole('button', { name: /Copy Link/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Open Link/ })).toBeNull();
    expect(screen.getByText(/VAT ID:/)).toBeTruthy();
  });

  it('prints the same choices, in solid black and bold at the same sizes', async () => {
    receipt({ ...ALL_OFF, public_link_enabled: 0 });
    const html = await printedPage();
    expect(html).toContain(INVOICE.seller_name_ar);
    expect(html).not.toContain(INVOICE.seller_name_en);
    expect(html).not.toContain(INVOICE.seller_street_ar);
    expect(html).not.toContain(INVOICE.seller_vat_number);
    expect(html).not.toContain(INVOICE.seller_cr_number);
    expect(html).not.toContain(INVOICE.cashier_name ?? '');
    expect(html).not.toContain('QR Code');
    // Thermal paper prints grey faintly: every line black and bold, sizes unchanged
    // (src/index.css, which the test page does not load).
    const css = readFileSync('src/index.css', 'utf8').replace(/\s+/g, ' ');
    expect(css).toContain('.receipt-sheet .receipt-paper, .receipt-sheet .receipt-paper * { color: #000000 !important; font-weight: 700 !important; }');
  });
});

describe('a split payment on the receipt (owner, 2026-12-12)', () => {
  const SPLIT: Invoice = { ...INVOICE, payment_method: 'split', cash_amount: 20, card_amount: 14.5 };

  it('shows what was paid in cash and by card under the payment, on screen and on paper', async () => {
    receipt({ public_link_enabled: 0 }, SPLIT);
    expect(screen.getByText('Cash:').parentElement?.textContent).toMatch(/20\.00/);
    expect(screen.getByText('Card:').parentElement?.textContent).toMatch(/14\.50/);
    const html = await printedPage();
    expect(html).toMatch(/Cash:<\/span><span class="[^"]*">[^<]*20\.00/);
    expect(html).toMatch(/Card:<\/span><span class="[^"]*">[^<]*14\.50/);
    // Once, under the payment line: no second line after the total.
    expect(html).not.toContain('Cash / Card');
  });

  it('shows neither for a payment made one way', () => {
    receipt({});
    expect(screen.queryByText('Cash:')).toBeNull();
    expect(screen.queryByText('Card:')).toBeNull();
  });
});

describe('dine-in or takeaway on the receipt (owner, 2026-12-15)', () => {
  it('prints the order type large and boxed under the title, on screen and on paper', async () => {
    receipt({ public_link_enabled: 0 });
    const box = screen.getByText('Takeaway');
    expect(box.className).toContain('receipt-order-type');
    expect(box.className).toContain('text-xl');
    expect(box.className).toContain('border-2');
    // Right under the title.
    expect(box.previousElementSibling?.textContent).toBe('Sales Receipt');
    const html = await printedPage();
    expect(html).toMatch(/class="receipt-order-type[^"]*">Takeaway</);
  });

  it('says it in Arabic, for dine-in too', () => {
    render(
      <InvoiceReceiptModal
        invoice={{ ...INVOICE, order_type: 'dine_in' }}
        settings={SETTINGS}
        lang="ar"
        currentUser={admin()}
        onClose={callback()}
        onCreditNote={resolves(true)}
      />
    );
    expect(screen.getByText('محلي').className).toContain('receipt-order-type');
  });

  it('prints no box for a document from before the choice', () => {
    receipt({}, { ...INVOICE, order_type: null });
    expect(document.querySelector('.receipt-order-type')).toBeNull();
    expect(screen.queryByText('Takeaway')).toBeNull();
  });
});

describe('the public invoice page follows the settings', () => {
  const answer = (status: number, body: unknown) =>
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  it('says the link is not available when the restaurant turned it off', async () => {
    answer(404, { error: 'The public invoice link is turned off.', code: 'PUBLIC_LINK_DISABLED' });
    renderPlain(<PublicInvoicePage uuid="abc" />);
    expect(await screen.findByText('رابط الفاتورة العام غير متاح')).toBeTruthy();
    expect(screen.queryByText('الفاتورة غير موجودة')).toBeNull();
  });

  it('still says not found for an unknown invoice', async () => {
    answer(404, { error: 'Invoice not found.', code: 'INVOICE_NOT_FOUND' });
    renderPlain(<PublicInvoicePage uuid="abc" />);
    expect(await screen.findByText('الفاتورة غير موجودة')).toBeTruthy();
  });

  it('shows no empty English name or address line for what the server left out', async () => {
    const items = INVOICE.items;
    answer(200, {
      invoice: { ...INVOICE, items },
      store: { name_ar: 'مطعم الحي', name_en: '', vat_number: '', cr_number: '', street_ar: '', building_no: '', city_ar: '', postal_code: '', public_base_url: '' },
    });
    const { container } = renderPlain(<PublicInvoicePage uuid={INVOICE.uuid} />);
    expect(await screen.findByText('مطعم الحي')).toBeTruthy();
    expect(container.textContent).not.toContain('·');
    expect(screen.queryByText(/الرقم الضريبي:/)).toBeNull();
    expect(screen.queryByText(/السجل التجاري:/)).toBeNull();
  });
});
