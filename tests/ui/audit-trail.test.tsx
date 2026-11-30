// @vitest-environment jsdom
import { fireEvent, render as renderPlain, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AuditLogEntry } from '../../shared/types.ts';
import { AuditLogView, describeDetails, type AuditLogPage, type AuditLogQuery } from '../../src/features/settings/AuditLogView.tsx';
import { InvoiceReceiptModal } from '../../src/components/InvoiceReceiptModal.tsx';
import { LogoSettings } from '../../src/features/settings/LogoSettings.tsx';
import { admin, callback, INVOICE, resolves, SETTINGS } from './fixtures.ts';

/** Each render with a query client of its own, as App provides one (R4.1). */
const render = (ui: ReactElement) =>
  renderPlain(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

// R3.4 in the UI: the receipt prints the restaurant as it was on the invoice,
// and the audit log is readable by whoever holds audit.view.

describe('the receipt (R3.4)', () => {
  it('prints the seller saved on the invoice, not the settings of today', () => {
    render(
      <InvoiceReceiptModal
        invoice={INVOICE}
        settings={SETTINGS}
        lang="en"
        currentUser={admin()}
        onClose={callback()}
        onCreditNote={resolves(true)}
      />
    );
    expect(screen.getByText(INVOICE.seller_name_ar)).toBeTruthy();
    expect(screen.getByText(new RegExp(INVOICE.seller_vat_number))).toBeTruthy();
    expect(screen.queryByText(SETTINGS.name_ar)).toBeNull();
  });
});

/** The lines without the direction marks that keep each value apart. */
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, '');

const ROW: AuditLogEntry = {
  id: 7,
  created_at: '2026-11-29T10:00:00.000Z',
  user_id: 1,
  user_name: 'Owner Admin',
  action: 'product.update',
  entity_type: 'product',
  entity_id: 3,
  entity_ref: 'TEA-1 · شاي',
  details: { changes: { sell_price: { from: 10, to: 12 } } },
  request_id: 'req-1',
};

describe('the audit log screen (R3.4)', () => {
  const load = (page: AuditLogPage = { rows: [ROW], total: 1 }) =>
    vi.fn<(query: AuditLogQuery) => Promise<AuditLogPage | null>>(async () => page);

  it('shows who did what, to which document, and what changed', async () => {
    render(<AuditLogView lang="ar" users={[]} pageSize={10} onLoad={load()} />);
    // The row arrives after the query resolves; the action also names a filter option.
    expect(await screen.findByText('Owner Admin')).toBeTruthy();
    expect(screen.getAllByText('تعديل صنف').some((el) => el.tagName === 'TD')).toBe(true);
    expect(screen.getByText('TEA-1 · شاي')).toBeTruthy();
    expect(screen.getByText('سعر البيع: 10.00 ر.س ← 12.00 ر.س', { normalizer: plain })).toBeTruthy();
  });

  it('asks for the chosen action from the first page', async () => {
    const onLoad = load();
    render(<AuditLogView lang="ar" users={[]} pageSize={10} onLoad={onLoad} />);
    await screen.findByText('Owner Admin');
    fireEvent.change(screen.getByLabelText('العملية'), { target: { value: 'invoice.create' } });
    await waitFor(() => expect(onLoad).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, action: 'invoice.create' }));
  });

  it('says so when nothing matches', async () => {
    render(<AuditLogView lang="ar" users={[]} pageSize={10} onLoad={load({ rows: [], total: 0 })} />);
    expect(await screen.findByText('لا توجد عمليات مطابقة')).toBeTruthy();
  });

  it('turns the details into readable lines, and a password change into words', () => {
    expect(describeDetails({ changes: { phone: { from: '', to: '050' } }, password_changed: true }, 'ar').map(plain)).toEqual([
      'الجوال: — ← 050',
      'تغيّرت كلمة المرور',
    ]);
    expect(describeDetails({ permissions_added: ['reports.view'], permissions_removed: [] }, 'en').map(plain)).toEqual([
      'Permissions added: View Financial & Operational Reports',
    ]);
  });

  it('writes a sale in Arabic words, as the owner reads it (2026-11-30)', () => {
    const sale = { grand_total: 31.63, discount_total: 0, payment_method: 'cash', invoice_subtype: '0200000', customer_id: null, lines: 3 };
    expect(describeDetails(sale, 'ar').map(plain)).toEqual([
      'الإجمالي: 31.63 ر.س',
      'الخصم: 0.00 ر.س',
      'طريقة الدفع: نقدي',
      'نوع الفاتورة: مبسطة',
      'العميل: عميل نقدي',
      'عدد البنود: 3',
    ]);
  });

  it('keeps a field it has no label for under its own name', () => {
    expect(describeDetails({ something_new: 5 }, 'ar').map(plain)).toEqual(['something_new: 5']);
  });
});

describe('the receipt: cashier and logo (owner, 2026-11-30)', () => {
  it("prints the cashier's name, and the logo above the restaurant when there is one", () => {
    const { container } = render(
      <InvoiceReceiptModal
        invoice={INVOICE}
        settings={{ ...SETTINGS, logo_updated_at: '2026-11-30T09:00:00.000Z' }}
        lang="en"
        currentUser={admin()}
        onClose={callback()}
        onCreditNote={resolves(true)}
      />
    );
    expect(screen.getByText('Cashier:')).toBeTruthy();
    expect(screen.getByText(INVOICE.cashier_name ?? '')).toBeTruthy();
    const logo = container.querySelector('img[src^="/api/public/logo"]');
    expect(logo?.getAttribute('src')).toBe('/api/public/logo?v=2026-11-30T09%3A00%3A00.000Z');
  });

  it('prints neither without them', () => {
    const { container } = render(
      <InvoiceReceiptModal
        invoice={{ ...INVOICE, cashier_name: null }}
        settings={SETTINGS}
        lang="en"
        currentUser={admin()}
        onClose={callback()}
        onCreditNote={resolves(true)}
      />
    );
    expect(screen.queryByText('Cashier:')).toBeNull();
    expect(container.querySelector('img[src^="/api/public/logo"]')).toBeNull();
  });
});

describe('the logo in the settings (owner, 2026-11-30)', () => {
  it('offers an upload when there is no logo', () => {
    render(<LogoSettings lang="ar" logoVersion={null} onUpload={resolves(true)} onRemove={resolves(true)} onNotify={callback()} />);
    expect(screen.getByText('لا يوجد شعار')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'رفع شعار' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'حذف الشعار' })).toBeNull();
  });

  it('shows the logo and removes it after a confirmation', async () => {
    const onRemove = resolves(true);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { container } = render(
      <LogoSettings lang="ar" logoVersion="2026-11-30T09:00:00.000Z" onUpload={resolves(true)} onRemove={onRemove} onNotify={callback()} />
    );
    expect(container.querySelector('img')?.getAttribute('src')).toContain('/api/public/logo?v=');
    fireEvent.click(screen.getByRole('button', { name: 'حذف الشعار' }));
    await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1));
  });
});
