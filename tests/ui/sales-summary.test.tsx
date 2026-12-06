// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rangeOf } from '../../src/features/reports/periods.ts';
import { InvoicesSettingsView } from '../../src/features/settings/InvoicesSettingsView.tsx';
import { riyadhToday } from '../../shared/dates.ts';
import type { ReportRange } from '../../shared/schemas/reports.ts';
import type { Invoice, SalesSummary } from '../../shared/types.ts';
import { INVOICE, SETTINGS, admin, callback, fakeReports, resolves } from './fixtures.ts';
import { vi } from 'vitest';

// The sales summary computed by the server (R6.1, first step, 2026-12-01).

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
  top_items: [{ product_id: 1, name_ar: 'شاورما', name_en: 'Shawarma', qty: 105, total: 2415 }],
  days: [{ date: '2026-11-20', invoices: 105, sales: 2415, returns: 0, net: 2415 }],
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
});

function renderReports(options: { load?: (range: ReportRange) => Promise<SalesSummary | null>; invoices?: Invoice[] } = {}) {
  const load = vi.fn<(range: ReportRange) => Promise<SalesSummary | null>>(options.load ?? (async () => SUMMARY));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InvoicesSettingsView
        lang="ar"
        currentUser={admin()}
        tab="reports"
        onTabChange={callback()}
        settings={SETTINGS}
        invoices={options.invoices ?? []}
        products={[]}
        customers={[]}
        suppliers={[]}
        purchases={[]}
        movements={[]}
        vouchers={[]}
        users={[]}
        roles={[]}
        onCreateVoucher={resolves(true)}
        onVoidVoucher={resolves(true)}
        onStockMovement={resolves(true)}
        onUpdateSettings={resolves(true)}
        onCreateUser={resolves(true)}
        onUpdateUser={resolves(true)}
        onDeleteUser={resolves(true)}
        onCreateRole={resolves(null)}
        onUpdateRole={resolves(true)}
        onDeleteRole={resolves(true)}
        onUploadLogo={resolves(true)}
        onRemoveLogo={resolves(true)}
        onLoadAuditLogs={resolves(null)}
        onLoadSalesSummary={load}
        onLoadReport={fakeReports()}
        onDownloadBackup={resolves(true)}
        onLoadBackupStatus={resolves({ latest: null })}
        onNotify={callback()}
      />
    </QueryClientProvider>
  );
  return load;
}
const panel = () => screen.getByRole('region', { name: 'ملخص المبيعات' });
const line = (title: string, label: string) => {
  const box = within(panel()).getByRole('heading', { name: title }).parentElement!;
  return within(box).getByText(label).parentElement!.textContent ?? '';
};

describe('the summary above the reports', () => {
  it("opens on today's figures", async () => {
    const load = renderReports();
    const today = riyadhToday();
    await waitFor(() => expect(load).toHaveBeenCalledWith({ from: today, to: today }));
    expect(within(panel()).getByRole('button', { name: 'اليوم' }).getAttribute('aria-pressed')).toBe('true');
    await within(panel()).findByText('صافي المبيعات بعد المرتجعات');
    expect(panel().textContent).toContain('2,455.00');
    expect(line('المبيعات', 'الخصومات')).toContain('6.00');
    expect(line('طرق الدفع بعد المرتجعات', 'نقدي')).toContain('2,407.00');
    expect(line('الضريبة', 'الضريبة المستحقة (تقريبية)')).toContain('314.22');
    expect(line('الربح', 'مجمل الربح')).toContain('1,173.78');
    expect(within(panel()).getByText('شاورما').closest('tr')!.textContent).toContain('105');
  });

  it('asks for the month, and for dates typed in', async () => {
    const load = renderReports();
    const today = riyadhToday();
    fireEvent.click(within(panel()).getByRole('button', { name: 'هذا الشهر' }));
    await waitFor(() => expect(load).toHaveBeenCalledWith({ from: `${today.slice(0, 8)}01`, to: today }));
    fireEvent.click(within(panel()).getByRole('button', { name: 'فترة محددة' }));
    fireEvent.change(within(panel()).getByLabelText('من تاريخ'), { target: { value: '2026-11-20' } });
    fireEvent.change(within(panel()).getByLabelText('إلى تاريخ'), { target: { value: '2026-11-21' } });
    await waitFor(() => expect(load).toHaveBeenCalledWith({ from: '2026-11-20', to: '2026-11-21' }));
  });

  it('never asks for a period that ends before it starts', async () => {
    const load = renderReports();
    fireEvent.click(within(panel()).getByRole('button', { name: 'فترة محددة' }));
    fireEvent.change(within(panel()).getByLabelText('من تاريخ'), { target: { value: '2026-11-25' } });
    fireEvent.change(within(panel()).getByLabelText('إلى تاريخ'), { target: { value: '2026-11-20' } });
    expect(await within(panel()).findByText('تاريخ البداية بعد تاريخ النهاية')).toBeTruthy();
    expect(load).not.toHaveBeenCalledWith({ from: '2026-11-25', to: '2026-11-20' });
  });

  it('says so when it could not load, and tries again on request', async () => {
    const load = renderReports({ load: async () => null });
    fireEvent.click(await within(panel()).findByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it('leaves the profit out when the server does not send it', async () => {
    const { profit: _profit, ...noProfit } = SUMMARY;
    renderReports({ load: async () => noProfit });
    await within(panel()).findByText('صافي المبيعات بعد المرتجعات');
    expect(within(panel()).queryByText('مجمل الربح')).toBeNull();
  });
});

describe('the notice on the reports computed in the browser', () => {
  // Gone with R6.1e (2026-12-05): every report reads every document on the server now.
  it('never shows, however many invoices the screens hold', () => {
    renderReports({ invoices: Array.from({ length: 100 }, (_, i) => ({ ...INVOICE, id: 1000 + i, invoice_number: `INV-2026-${String(i).padStart(5, '0')}` })) });
    expect(screen.queryByRole('note')).toBeNull();
  });
});
