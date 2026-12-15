// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SalesView } from '../../src/features/sales/SalesView.tsx';
import type { LedgerPage, LedgerQuery } from '../../src/features/sales/types.ts';
import { parseCsv } from '../../shared/csv.ts';
import { riyadhDateTime, riyadhToday } from '../../shared/dates.ts';
import type { AuthUser, Customer, Invoice, InvoiceItem, Language, Product } from '../../shared/types.ts';
import type { InvoiceFilter } from '../../shared/schemas/invoice-list.ts';
import type { InvoiceSummary } from '../../shared/types.ts';
import {
  CUSTOMER,
  DRINK,
  INVOICE,
  PRODUCT,
  SETTINGS,
  admin,
  callback,
  catchFiles,
  fakeExport,
  fakeLedger,
  fakeSalesFigures,
  makeUser,
  resolves,
  withQueries,
} from './fixtures.ts';

// R4.6d: what the sales screen does, written before it was split into
// src/features/sales and kept green after. Figures worked out by hand. Since
// 2026-12-05 the ledger is searched and paged by the server (onLoadInvoices,
// played here by fakeLedger); its tests changed with it, the rest did not.
// Since 2026-12-15 the figures, the analytics and the customers come from the
// server too (fakeSalesFigures): the same hand-worked numbers, now awaited.

const OUT: Product = { ...PRODUCT, id: 13, sku: 'OUT-1', name_ar: 'صنف نافد', name_en: 'Gone', stock_qty: 0 };
const LAST: Product = { ...PRODUCT, id: 14, sku: 'LAST-1', name_ar: 'آخر حبة', name_en: 'Last One', stock_qty: 1 };
const PRODUCTS = [OUT, PRODUCT, DRINK, LAST];
const BAD_VAT: Customer = { ...CUSTOMER, id: 4, name_ar: 'عميل برقم خاطئ', name_en: 'Bad VAT', vat_number: '123' };
const CUSTOMERS = [CUSTOMER, BAD_VAT];

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
const line = (p: Product, qty: number, sub: number, vat: number): InvoiceItem => ({
  product_id: p.id, sku: p.sku, name_ar: p.name_ar, name_en: p.name_en, unit_ar: p.unit_ar,
  qty, unit_price: p.sell_price, discount: 0, tax_rate: 15, tax_category: 'S', line_subtotal: sub, line_vat: vat, line_total: sub + vat,
});
const SALE_TODAY: Invoice = { ...INVOICE, created_at: daysAgo(0) }; // cash 34.50: 1 dish
const SALE_OLD: Invoice = {
  ...INVOICE, id: 22, uuid: '00000000-0000-4000-8000-000000000022', invoice_number: 'INV-2026-00022',
  invoice_subtype: '0100000', payment_method: 'card', cash_amount: 0, card_amount: 69,
  customer_id: CUSTOMER.id, customer_name: CUSTOMER.name_ar, customer_vat: CUSTOMER.vat_number,
  subtotal: 60, vat_total: 9, grand_total: 69, created_at: daysAgo(10), items: [line(PRODUCT, 2, 60, 9)],
};
const CREDIT: Invoice = {
  ...SALE_OLD, id: 23, uuid: '00000000-0000-4000-8000-000000000023', invoice_number: 'CN-2026-00001',
  invoice_type_code: '381', related_invoice_number: SALE_OLD.invoice_number, created_at: daysAgo(9),
};
const SALE_SPLIT: Invoice = {
  ...INVOICE, id: 24, uuid: '00000000-0000-4000-8000-000000000024', invoice_number: 'INV-2026-00024',
  payment_method: 'split', cash_amount: 10, card_amount: 6, subtotal: 13.91, vat_total: 2.09, grand_total: 16,
  order_type: 'dine_in', created_at: daysAgo(0), items: [line(DRINK, 2, 13.91, 2.09)],
};
const INVOICES = [SALE_TODAY, SALE_OLD, CREDIT, SALE_SPLIT];

function renderSales(
  options: {
    user?: AuthUser;
    canViewCost?: boolean;
    lang?: Language;
    ok?: boolean;
    server?: Invoice[];
    ledgerFails?: boolean;
    figuresFail?: boolean;
    exportLimit?: number;
    linkOff?: boolean;
  } = {}
) {
  const ok = options.ok ?? true;
  let customers = CUSTOMERS;
  let invoices = INVOICES;
  let refresh = () => {};
  const handlers = {
    // What the server holds (by default what the screen holds), or an answer that failed.
    onLoadInvoices: options.ledgerFails
      ? vi.fn<(query: LedgerQuery) => Promise<LedgerPage | null>>(async () => null)
      : fakeLedger(options.server ?? INVOICES),
    onExportInvoices: fakeExport(options.server ?? INVOICES, options.exportLimit),
    ...fakeSalesFigures(options.server ?? INVOICES, PRODUCTS, options.canViewCost ?? true),
    ...(options.figuresFail ? { onLoadSummary: vi.fn<(filter: InvoiceFilter) => Promise<InvoiceSummary | null>>(async () => null) } : {}),
    onCreateSale: resolves(ok),
    onCreditNote: resolves(ok),
    // As in App: the new customer is in the list before the save resolves.
    onCreateCustomer: vi.fn<(payload: Omit<Customer, 'id' | 'created_at'>) => Promise<number>>(async (payload) => {
      if (!ok) return 0;
      customers = [...customers, { ...CUSTOMER, ...payload, id: 9 }];
      refresh();
      return 9;
    }),
    onUpdateCustomer: resolves(ok),
    onOpenReceipt: callback(),
    onNotify: callback(),
  };
  const wrap = withQueries();
  const screenWith = () =>
    wrap(
      <SalesView
        lang={options.lang ?? 'ar'}
        currentUser={options.user ?? admin()}
        settings={options.linkOff ? { ...SETTINGS, public_link_enabled: 0 } : SETTINGS}
        products={PRODUCTS}
        customers={customers}
        invoices={invoices}
        canViewCost={options.canViewCost ?? true}
        {...handlers}
      />
    );
  const view = render(screenWith());
  refresh = () => view.rerender(screenWith());
  /** A new document in the workspace, as after a sale here or at the till. */
  const addInvoice = (invoice: Invoice) => {
    invoices = [invoice, ...invoices];
    refresh();
  };
  return { ...handlers, addInvoice };
}

/** The ledger's first page has come from the server. */
const ledgerShown = () => screen.findByText(SALE_TODAY.invoice_number);
const searchBox = () => screen.getByPlaceholderText('ابحث برقم الفاتورة أو العميل...');

const tab = (name: string) => screen.getByText(name).closest('button')!;
const row = (text: string) => screen.getByText(text).closest('tr')!;
const figure = (label: string) => screen.getByText(label).parentElement!.textContent ?? '';
const saleDialog = () => screen.getByRole('dialog', { name: '+ فاتورة مبيعات' });
const near = (text: string) => within(saleDialog()).getByText(text).parentElement!.querySelector('input') as HTMLInputElement;
const combos = () => within(saleDialog()).getAllByRole('combobox') as HTMLSelectElement[]; // type, customer, payment, order type, product
const productPicker = () => within(saleDialog()).getByLabelText('الصنف') as HTMLSelectElement;
const paymentPicker = () => within(saleDialog()).getByLabelText('طريقة الدفع') as HTMLSelectElement;
const orderTypePicker = () => within(saleDialog()).getByLabelText('نوع الطلب') as HTMLSelectElement;
/** Since 2026-12-15 (owner) the payment method and dine-in or takeaway start empty and must be chosen. */
const choose = (payment = 'cash', orderType = 'takeaway') => {
  fireEvent.change(paymentPicker(), { target: { value: payment } });
  fireEvent.change(orderTypePicker(), { target: { value: orderType } });
};
const addItem = () => fireEvent.click(within(saleDialog()).getByRole('button', { name: /إضافة صنف/ }));
const issue = () => fireEvent.click(within(saleDialog()).getByRole('button', { name: 'اعتماد وإصدار فاتورة المبيعات' }));

describe('the summary', () => {
  it('nets the returns out of sales, VAT and profit', async () => {
    renderSales();
    // 34.50 + 69.00 + 16.00 − 69.00 = 50.50; 3 sales, 1 return
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/50\.50/));
    expect(figure('صافي المبيعات')).toContain('3 فاتورة بيع · 1 مرتجع');
    // net 30 + 60 − 60 + 13.91 = 43.91; cost 12 + 24 − 24 + 24 = 36 → 7.91, margin 18%
    expect(figure('الربح التقديري')).toMatch(/7\.91/);
    expect(figure('الربح التقديري')).toContain('هامش الربح: 18%');
    // cash 34.50 + 10.00 = 44.50; card 69 − 69 + 6 = 6.00
    expect(figure('نقدي مقابل مدى')).toMatch(/44\.50/);
    expect(figure('نقدي مقابل مدى')).toMatch(/شبكة: 6\.00/);
    // VAT 4.50 + 9.00 + 2.09 − 9.00 = 6.59
    expect(figure('صافي ضريبة المخرجات')).toMatch(/6\.59/);
    expect(figure('صافي ضريبة المخرجات')).toMatch(/مرتجعات: 69\.00/);
  });

  it('hides the profit from someone without cost permission', async () => {
    renderSales({ canViewCost: false });
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/50\.50/));
    expect(screen.queryByText('الربح التقديري')).toBeNull();
  });

  it('adds up what the ledger keeps: the period, kind, payment and search, with a way back to every invoice', async () => {
    const { onLoadSummary } = renderSales();
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/50\.50/));
    expect(onLoadSummary).toHaveBeenLastCalledWith({});
    expect(screen.queryByText('الأرقام والتحليلات لما تعرضه تصفية السجل الحالية')).toBeNull();

    const [period, kind] = screen.getAllByRole('combobox');
    const today = riyadhToday();
    fireEvent.change(period, { target: { value: 'today' } });
    // Today: 34.50 cash and the split 16.00 (10.00 cash, 6.00 card); 2 sales, no return.
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/50\.50/));
    await waitFor(() => expect(figure('صافي المبيعات')).toContain('2 فاتورة بيع · 0 مرتجع'));
    expect(onLoadSummary).toHaveBeenLastCalledWith({ from: today, to: today });
    expect(figure('صافي ضريبة المخرجات')).toMatch(/مرتجعات: 0\.00/);
    expect(screen.getByText('الأرقام والتحليلات لما تعرضه تصفية السجل الحالية')).toBeTruthy();

    fireEvent.change(period, { target: { value: 'all' } });
    fireEvent.change(kind, { target: { value: '381' } });
    // The credit note alone: −69.00, its profit back out: net −60 + cost 24 = −36.00.
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/-69\.00/));
    expect(figure('الربح التقديري')).toMatch(/-36\.00/);
    expect(onLoadSummary).toHaveBeenLastCalledWith({ type: '381' });

    fireEvent.change(kind, { target: { value: 'all' } });
    fireEvent.change(searchBox(), { target: { value: 'شركة' } });
    // The company's sale and its return cancel out.
    await waitFor(() => expect(onLoadSummary).toHaveBeenLastCalledWith({ q: 'شركة' }));
    await waitFor(() => expect(figure('صافي المبيعات')).toContain('1 فاتورة بيع · 1 مرتجع'));
    expect(figure('صافي المبيعات')).toMatch(/0\.00/);

    fireEvent.click(screen.getByRole('button', { name: 'عرض كل الفواتير' }));
    await waitFor(() => expect(figure('صافي المبيعات')).toContain('3 فاتورة بيع · 1 مرتجع'));
    expect((searchBox() as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('الأرقام والتحليلات لما تعرضه تصفية السجل الحالية')).toBeNull();
  });

  it('asks again after a sale or a credit note', async () => {
    const { onLoadSummary, addInvoice } = renderSales();
    await waitFor(() => expect(figure('صافي المبيعات')).toMatch(/50\.50/));
    const asked = onLoadSummary.mock.calls.length;
    addInvoice({ ...INVOICE, id: 30, uuid: '00000000-0000-4000-8000-000000000030', invoice_number: 'INV-2026-00030' });
    await waitFor(() => expect(onLoadSummary.mock.calls.length).toBeGreaterThan(asked));
  });

  it('shows dashes, not zeros, when the server could not answer', async () => {
    renderSales({ figuresFail: true });
    await waitFor(() => expect(figure('صافي المبيعات')).toContain('تعذّر تحميل الأرقام، حاول مرة أخرى'));
    expect(figure('صافي المبيعات')).toContain('—');
    expect(figure('صافي المبيعات')).not.toMatch(/0\.00/);
  });
});

describe('the ledger', () => {
  it('shows each document with its customer, payment, amounts and return state', async () => {
    const { onLoadInvoices } = renderSales();
    await ledgerShown();
    expect(onLoadInvoices).toHaveBeenCalledWith({ page: 1, pageSize: 10 });
    const old = row(SALE_OLD.invoice_number).textContent ?? '';
    expect(old).toContain('تم الإرجاع (CN-2026-00001)');
    expect(old).toContain('ضريبية (B2B)');
    expect(old).toContain(CUSTOMER.vat_number);
    expect(old).toContain('مدى / شبكة');
    const credit = row(CREDIT.invoice_number).textContent ?? '';
    expect(credit).toContain(`مرتجع للفاتورة ${SALE_OLD.invoice_number}`);
    expect(credit).toMatch(/-69\.00/);
    expect(row(SALE_SPLIT.invoice_number).textContent).toContain('10 / 6');
    expect(row(SALE_TODAY.invoice_number).textContent).toContain('مبسطة (B2C)');
  });

  it('shows each document as dine-in or takeaway, and a dash for one from before the choice', async () => {
    const before: Invoice = { ...SALE_TODAY, id: 31, invoice_number: 'INV-2026-00031', order_type: null };
    renderSales({ server: [SALE_TODAY, SALE_SPLIT, before] });
    await ledgerShown();
    expect(screen.getByRole('columnheader', { name: 'نوع الطلب' })).toBeTruthy();
    expect(row(SALE_TODAY.invoice_number).textContent).toContain('سفري');
    expect(row(SALE_SPLIT.invoice_number).textContent).toContain('محلي');
    const old = row(before.invoice_number).textContent ?? '';
    expect(old).toContain('—');
    expect(old).not.toMatch(/سفري|محلي/);
  });

  it('asks the server with the search once the typing stops, and with the period, kind and payment', async () => {
    const { onLoadInvoices } = renderSales();
    await ledgerShown();
    fireEvent.change(searchBox(), { target: { value: 'ش' } });
    fireEvent.change(searchBox(), { target: { value: 'شركة' } });
    await waitFor(() => expect(screen.queryByText(SALE_TODAY.invoice_number)).toBeNull());
    expect(screen.getByText(SALE_OLD.invoice_number)).toBeTruthy();
    expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, q: 'شركة' });
    // One request for the word, not one per letter.
    expect(onLoadInvoices).not.toHaveBeenCalledWith(expect.objectContaining({ q: 'ش' }));
    fireEvent.change(searchBox(), { target: { value: 'لا شيء' } });
    expect(await screen.findByText('لا توجد فواتير مبيعات مطابقة')).toBeTruthy();
    fireEvent.change(searchBox(), { target: { value: '' } });
    await ledgerShown();

    const [period, kind, payment] = screen.getAllByRole('combobox');
    const today = riyadhToday();
    fireEvent.change(period, { target: { value: 'today' } });
    await waitFor(() => expect(screen.queryByText(SALE_OLD.invoice_number)).toBeNull());
    expect(screen.getByText(SALE_SPLIT.invoice_number)).toBeTruthy();
    expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, from: today, to: today });
    fireEvent.change(period, { target: { value: 'all' } });
    fireEvent.change(kind, { target: { value: '381' } });
    await waitFor(() => expect(screen.queryByText(SALE_TODAY.invoice_number)).toBeNull());
    expect(screen.getByText(CREDIT.invoice_number)).toBeTruthy();
    expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, type: '381' });
    fireEvent.change(kind, { target: { value: 'all' } });
    fireEvent.change(payment, { target: { value: 'split' } });
    await waitFor(() => expect(screen.queryByText(SALE_OLD.invoice_number)).toBeNull());
    expect(screen.getByText(SALE_SPLIT.invoice_number)).toBeTruthy();
    expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, payment: 'split' });
  });

  it('finds a document older than those the screen holds, and returns it', async () => {
    const OLDEST: Invoice = { ...INVOICE, id: 5, uuid: '00000000-0000-4000-8000-000000000005', invoice_number: 'INV-2025-00005', created_at: daysAgo(400) };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { onCreditNote } = renderSales({ server: [OLDEST, ...INVOICES] });
    await ledgerShown();
    fireEvent.change(searchBox(), { target: { value: '2025-00005' } });
    await screen.findByText(OLDEST.invoice_number);
    fireEvent.click(within(row(OLDEST.invoice_number)).getByRole('button', { name: 'إصدار إشعار دائن (381)' }));
    await waitFor(() => expect(onCreditNote).toHaveBeenCalledWith(OLDEST.id));
  });

  it("goes through the server's pages, and back to the first on a new filter", async () => {
    const many: Invoice[] = Array.from({ length: 25 }, (_, i) => ({
      ...INVOICE,
      id: 100 + i,
      uuid: `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`,
      invoice_number: `INV-2026-${String(100 + i).padStart(5, '0')}`,
    }));
    const { onLoadInvoices } = renderSales({ server: many });
    await screen.findByText('INV-2026-00124');
    expect(screen.queryByText('INV-2026-00114')).toBeNull();
    expect(screen.getByText(/عرض/).textContent).toMatch(/1\s*–\s*10 من 25/);
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await screen.findByText('INV-2026-00114');
    expect(screen.queryByText('INV-2026-00124')).toBeNull();
    expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 2, pageSize: 10 });
    fireEvent.change(screen.getAllByRole('combobox')[2], { target: { value: 'cash' } });
    await waitFor(() => expect(onLoadInvoices).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, payment: 'cash' }));
    await screen.findByText('INV-2026-00124');
  });

  it('asks again after a sale or a credit note', async () => {
    const { onLoadInvoices, addInvoice } = renderSales();
    await ledgerShown();
    const asked = onLoadInvoices.mock.calls.length;
    addInvoice({ ...INVOICE, id: 30, uuid: '00000000-0000-4000-8000-000000000030', invoice_number: 'INV-2026-00030' });
    await waitFor(() => expect(onLoadInvoices.mock.calls.length).toBeGreaterThan(asked));
  });

  it('says so when the server could not answer', async () => {
    renderSales({ ledgerFails: true });
    expect(await screen.findByText('تعذّر تحميل الفواتير، حاول مرة أخرى')).toBeTruthy();
  });

  it('prints, copies the public link, and offers a return only on a sale not yet returned', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { onOpenReceipt, onNotify, onCreditNote } = renderSales();
    await ledgerShown();
    fireEvent.click(within(row(SALE_TODAY.invoice_number)).getByRole('button', { name: /طباعة/ }));
    expect(onOpenReceipt).toHaveBeenCalledWith({ ...SALE_TODAY, returned_by: null });

    fireEvent.click(within(row(SALE_TODAY.invoice_number)).getByTitle('نسخ رابط الفاتورة العام'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`/i/${SALE_TODAY.uuid}`)));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('تم نسخ رابط الفاتورة العام'));

    expect(within(row(SALE_OLD.invoice_number)).queryByRole('button', { name: 'إصدار إشعار دائن (381)' })).toBeNull();
    expect(within(row(CREDIT.invoice_number)).queryByRole('button', { name: 'إصدار إشعار دائن (381)' })).toBeNull();
    fireEvent.click(within(row(SALE_TODAY.invoice_number)).getByRole('button', { name: 'إصدار إشعار دائن (381)' }));
    await waitFor(() => expect(onCreditNote).toHaveBeenCalledWith(SALE_TODAY.id));
  });

  it("shows an invoice's lines, payments and link, and prints from there", async () => {
    const { onOpenReceipt } = renderSales();
    await ledgerShown();
    fireEvent.click(within(row(SALE_SPLIT.invoice_number)).getByRole('button', { name: /التفاصيل/ }));
    const dialog = screen.getByRole('dialog', { name: SALE_SPLIT.invoice_number });
    expect(dialog.textContent).toContain(DRINK.name_ar);
    expect(dialog.textContent).toMatch(/نوع الطلب: محلي/);
    expect(dialog.textContent).toMatch(/نقدي: 10\.00/);
    expect(dialog.textContent).toMatch(/شبكة: 6\.00/);
    expect(dialog.textContent).toMatch(/الإجمالي: 16\.00/);
    expect(within(dialog).getByRole('link', { name: /الرابط العام/ }).getAttribute('href')).toBe(`/i/${SALE_SPLIT.uuid}`);
    fireEvent.click(within(dialog).getByRole('button', { name: /طباعة حرارية/ }));
    expect(onOpenReceipt).toHaveBeenCalledWith({ ...SALE_SPLIT, returned_by: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers no public link to copy or open once the settings turn it off (owner, 2026-12-12)', async () => {
    renderSales({ linkOff: true });
    await ledgerShown();
    expect(within(row(SALE_TODAY.invoice_number)).queryByTitle('نسخ رابط الفاتورة العام')).toBeNull();
    fireEvent.click(within(row(SALE_SPLIT.invoice_number)).getByRole('button', { name: /التفاصيل/ }));
    const dialog = screen.getByRole('dialog', { name: SALE_SPLIT.invoice_number });
    expect(within(dialog).queryByRole('link', { name: /الرابط العام/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: /طباعة حرارية/ })).toBeTruthy();
  });
});

describe('the analytics', () => {
  it('splits cash and card, sums each day, and ranks the products with their profit', async () => {
    const { onLoadAnalytics } = renderSales();
    expect(onLoadAnalytics).not.toHaveBeenCalled();
    fireEvent.click(tab('الأرباح والأكثر مبيعاً'));
    // 44.50 of 50.50 is 88%
    expect(await screen.findByText('نقدي (88%)')).toBeTruthy();
    await screen.findByText(PRODUCT.sku);
    expect(screen.getByText('مدى / شبكة (12%)')).toBeTruthy();
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const today = rows.find((r) => r.startsWith(new Date().toISOString().slice(0, 4)) && r.includes('50.50'));
    expect(today).toBeTruthy();
    // Dish: 1 net, 30.00 revenue, 12.00 cost, 18.00 profit, 60%; drink: 2, 13.91, 24.00, −10.09
    const dish = row(PRODUCT.sku).textContent ?? '';
    expect(dish).toMatch(/30\.00/);
    expect(dish).toMatch(/18\.00/);
    expect(dish).toContain('60%');
    expect(row(DRINK.sku).textContent).toMatch(/-10\.09/);
  });

  it('shows no cost or profit columns without cost permission', async () => {
    renderSales({ canViewCost: false });
    fireEvent.click(tab('الأرباح والأكثر مبيعاً'));
    await screen.findByText(PRODUCT.sku);
    expect(screen.queryByText('مجمل الربح')).toBeNull();
    expect(screen.getByText('الأصناف الأكثر مبيعاً (صافي بعد المرتجعات)')).toBeTruthy();
  });

  it("follows the ledger's filters", async () => {
    const { onLoadAnalytics } = renderSales();
    const [, , payment] = screen.getAllByRole('combobox');
    fireEvent.change(payment, { target: { value: 'split' } });
    fireEvent.click(tab('الأرباح والأكثر مبيعاً'));
    // The split sale alone: 10.00 cash and 6.00 card, the drink only.
    expect(await screen.findByText('نقدي (63%)')).toBeTruthy();
    await screen.findByText(DRINK.sku);
    expect(screen.queryByText(PRODUCT.sku)).toBeNull();
    expect(onLoadAnalytics).toHaveBeenLastCalledWith({ payment: 'split' });
  });
});

describe('the customers', () => {
  it('lists each customer with its sales, and edits one', async () => {
    const { onUpdateCustomer, onLoadCustomerTotals } = renderSales();
    expect(onLoadCustomerTotals).not.toHaveBeenCalled();
    fireEvent.click(tab('دليل العملاء'));
    await waitFor(() => expect(row(CUSTOMER.name_ar).textContent).toMatch(/0\.00/)); // 69.00 sold, 69.00 returned
    const company = row(CUSTOMER.name_ar).textContent ?? '';
    expect(company).toContain(CUSTOMER.vat_number);
    // Its sale counts whatever the ledger's filters (option 4a); the other bought nothing.
    expect(within(row(CUSTOMER.name_ar)).getAllByRole('cell')[3].textContent).toBe('1');
    expect(within(row(BAD_VAT.name_ar)).getAllByRole('cell')[3].textContent).toBe('0');
    fireEvent.change(screen.getByPlaceholderText('ابحث باسم العميل أو الجوال أو الرقم الضريبي...'), { target: { value: 'خاطئ' } });
    expect(screen.queryByText(CUSTOMER.name_ar)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('ابحث باسم العميل أو الجوال أو الرقم الضريبي...'), { target: { value: '' } });

    fireEvent.click(within(row(CUSTOMER.name_ar)).getByRole('button', { name: /تعديل/ }));
    const dialog = screen.getByRole('dialog', { name: 'تعديل بيانات العميل' });
    const phone = within(dialog).getByText('رقم الجوال').parentElement!.querySelector('input')!;
    expect(phone.value).toBe(CUSTOMER.phone);
    fireEvent.change(phone, { target: { value: '0511111111' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ العميل' }));
    await waitFor(() =>
      expect(onUpdateCustomer).toHaveBeenCalledWith(CUSTOMER.id, {
        name_ar: CUSTOMER.name_ar,
        name_en: CUSTOMER.name_en,
        vat_number: CUSTOMER.vat_number,
        cr_number: CUSTOMER.cr_number,
        address_ar: CUSTOMER.address_ar,
        phone: '0511111111',
      })
    );
  });

  it('adds a customer from the header', async () => {
    const { onCreateCustomer } = renderSales();
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة عميل' }));
    const dialog = screen.getByRole('dialog', { name: '+ إضافة عميل' });
    fireEvent.change(within(dialog).getByText('اسم العميل (عربي)').parentElement!.querySelector('input')!, { target: { value: 'مؤسسة النور' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ العميل' }));
    await waitFor(() =>
      expect(onCreateCustomer).toHaveBeenCalledWith({ name_ar: 'مؤسسة النور', name_en: '', vat_number: '', cr_number: '', address_ar: '', phone: '' })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('a manual sale', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: '+ فاتورة مبيعات' }));

  it('starts on the first product in stock and adds one at a time, up to the stock', () => {
    const { onNotify } = renderSales();
    open();
    expect(productPicker().value).toBe(String(PRODUCT.id));
    addItem();
    addItem();
    const dish = within(saleDialog()).getByText(PRODUCT.name_ar).closest('tr')!;
    expect((within(dish).getByRole('spinbutton') as HTMLInputElement).value).toBe('2');
    // 2 × 30.00 = 60.00 to pay, VAT 7.83 inside
    expect(dish.textContent).toMatch(/7\.83/);
    expect(dish.textContent).toMatch(/60\.00/);

    fireEvent.change(productPicker(), { target: { value: String(LAST.id) } });
    addItem();
    addItem();
    expect(onNotify).toHaveBeenLastCalledWith('تم بلوغ الحد الأقصى للمخزون المتاح', 'error');
    fireEvent.change(productPicker(), { target: { value: String(OUT.id) } });
    addItem();
    expect(onNotify).toHaveBeenLastCalledWith('هذا الصنف منتهي من المخزون', 'error');
  });

  it('sends a cash sale at the VAT-inclusive total, with the discount off it', async () => {
    const { onCreateSale } = renderSales();
    open();
    addItem();
    addItem();
    fireEvent.change(near('الخصم (ر.س)'), { target: { value: '10' } });
    // 60.00 − 10.00 = 50.00; VAT 7.83 × 50/60 = 6.53; net 43.47 − cost 24 = 19.47 profit
    expect(saleDialog().textContent).toMatch(/الإجمالي:\s*50\.00/);
    expect(saleDialog().textContent).toMatch(/الضريبة:\s*6\.53/);
    expect(saleDialog().textContent).toMatch(/الربح:\s*19\.47/);
    choose('cash', 'dine_in');
    issue();
    await waitFor(() =>
      expect(onCreateSale).toHaveBeenCalledWith({
        items: [{ product_id: PRODUCT.id, qty: 2 }],
        invoice_subtype: '0200000',
        payment_method: 'cash',
        cash_amount: 50,
        order_type: 'dine_in',
        discount_total: 10,
        customer_id: null,
        idempotency_key: expect.any(String),
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('starts with no payment method and no order type, and issues nothing until both are chosen', () => {
    const { onCreateSale, onNotify } = renderSales();
    open();
    expect(paymentPicker().value).toBe('');
    expect(orderTypePicker().value).toBe('');
    expect(paymentPicker().required).toBe(true);
    expect(orderTypePicker().required).toBe(true);
    expect(Array.from(orderTypePicker().options).map((o) => o.textContent)).toEqual(['اختر...', 'محلي', 'سفري']);
    addItem();
    fireEvent.submit(saleDialog().querySelector('form')!);
    expect(onNotify).toHaveBeenLastCalledWith('اختر طريقة الدفع', 'error');
    fireEvent.change(paymentPicker(), { target: { value: 'card' } });
    fireEvent.submit(saleDialog().querySelector('form')!);
    expect(onNotify).toHaveBeenLastCalledWith('اختر نوع الطلب: محلي أو سفري', 'error');
    expect(onCreateSale).not.toHaveBeenCalled();
  });

  it('sends the cash part of a split, and nothing in cash for a card sale', async () => {
    const { onCreateSale } = renderSales();
    open();
    addItem();
    choose('split');
    fireEvent.change(near('المبلغ النقدي المدفوع (والباقي شبكة):'), { target: { value: '12' } });
    issue();
    await waitFor(() =>
      expect(onCreateSale).toHaveBeenCalledWith(expect.objectContaining({ payment_method: 'split', cash_amount: 12, order_type: 'takeaway' }))
    );

    open();
    addItem();
    choose('card');
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenLastCalledWith(expect.objectContaining({ payment_method: 'card', cash_amount: 0 })));
  });

  it('keeps the draft and the same key when refused, and a new key once the sale changes', async () => {
    const { onCreateSale } = renderSales({ ok: false });
    open();
    addItem();
    choose();
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenCalledTimes(1));
    expect(saleDialog()).toBeTruthy();
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenCalledTimes(2));
    const key = (n: number) => (onCreateSale.mock.calls[n][0] as { idempotency_key: string }).idempotency_key;
    expect(key(1)).toBe(key(0));
    addItem();
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenCalledTimes(3));
    expect(key(2)).not.toBe(key(0));
  });

  it('issues a tax invoice only to a customer with a valid VAT number', async () => {
    const { onCreateSale, onNotify } = renderSales();
    open();
    addItem();
    fireEvent.change(combos()[0], { target: { value: '0100000' } });
    expect(combos()[1].value).toBe(String(CUSTOMER.id)); // the first customer is chosen
    fireEvent.change(combos()[1], { target: { value: String(BAD_VAT.id) } });
    choose();
    issue();
    expect(onNotify).toHaveBeenLastCalledWith('الفاتورة الضريبية تتطلب رقماً ضريبياً صحيحاً للعميل (15 رقماً يبدأ وينتهي بـ 3)', 'error');
    expect(onCreateSale).not.toHaveBeenCalled();
    fireEvent.change(combos()[1], { target: { value: String(CUSTOMER.id) } });
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenCalledWith(expect.objectContaining({ invoice_subtype: '0100000', customer_id: CUSTOMER.id })));
  });

  it('adds a customer from the sale and selects it there', async () => {
    renderSales();
    open();
    fireEvent.click(within(saleDialog()).getByRole('button', { name: '+ عميل جديد' }));
    const dialog = screen.getByRole('dialog', { name: '+ إضافة عميل' });
    fireEvent.change(within(dialog).getByText('اسم العميل (عربي)').parentElement!.querySelector('input')!, { target: { value: 'مطعم الجار' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ العميل' }));
    });
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    expect(combos()[1].value).toBe('9');
  });

  it('sends no discount for a cashier without pos.discount', async () => {
    const { onCreateSale } = renderSales({ user: makeUser(['pos.access', 'sales.view', 'customers.manage']) });
    open();
    expect(within(saleDialog()).queryByText('الخصم (ر.س)')).toBeNull();
    addItem();
    choose();
    issue();
    await waitFor(() => expect(onCreateSale).toHaveBeenCalledWith(expect.objectContaining({ discount_total: 0, cash_amount: 30 })));
  });
});

describe('the buttons follow the permissions', () => {
  it('lets sales.view only look', async () => {
    renderSales({ user: makeUser(['sales.view']) });
    await ledgerShown();
    expect(screen.queryByRole('button', { name: '+ فاتورة مبيعات' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ إضافة عميل' })).toBeNull();
    expect(within(row(SALE_TODAY.invoice_number)).queryByRole('button', { name: 'إصدار إشعار دائن (381)' })).toBeNull();
    // The ledger's file is for the reports' readers (owner, 2026-12-06), not the cashier.
    expect(screen.queryByRole('button', { name: 'تصدير CSV' })).toBeNull();
  });

  it('gives the CSV file to those who read the reports', async () => {
    renderSales({ user: makeUser(['sales.view', 'reports.view']) });
    await ledgerShown();
    expect(screen.getByRole('button', { name: 'تصدير CSV' })).toBeTruthy();
  });
});

describe('the CSV file of the ledger (R6.4)', () => {
  const exportButton = () => screen.getByRole('button', { name: 'تصدير CSV' });

  it('holds every document the filters keep, not only the page, in Arabic, safe from formulas', async () => {
    const formula: Invoice = {
      ...SALE_TODAY, id: 30, invoice_number: 'INV-2026-00030', customer_name: '=HYPERLINK("http://x","y")',
      created_at: '2026-12-06T17:18:00.000Z', order_type: null,
    };
    const many: Invoice[] = Array.from({ length: 25 }, (_, i) => ({ ...INVOICE, id: 100 + i, invoice_number: `INV-2026-${String(100 + i).padStart(5, '0')}` }));
    const files = catchFiles();
    const { onExportInvoices, onNotify } = renderSales({ server: [CREDIT, SALE_SPLIT, formula, ...many] });
    await screen.findByText('INV-2026-00124');
    fireEvent.click(exportButton());
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('تم تصدير 28 فاتورة'));
    expect(onExportInvoices).toHaveBeenCalledWith({});
    const rows = parseCsv(await files[0].text());
    expect(rows[0]).toEqual([
      'رقم الفاتورة', 'النوع', 'التاريخ والوقت', 'العميل', 'الرقم الضريبي للعميل', 'طريقة الدفع', 'نوع الطلب', 'الصافي قبل الضريبة',
      'الخصم', 'الضريبة', 'الإجمالي', 'المدفوع نقداً', 'المدفوع شبكة', 'الفاتورة الأصلية', 'الكاشير',
    ]);
    // 28 documents and a line ending after the last one.
    expect(rows.slice(1).filter((r) => r.length > 1)).toHaveLength(28);
    const byNumber = new Map(rows.slice(1).map((r) => [r[0], r]));
    expect(byNumber.get(CREDIT.invoice_number)).toEqual([
      'CN-2026-00001', 'إشعار دائن (381)', riyadhDateTime(CREDIT.created_at), CUSTOMER.name_ar, CUSTOMER.vat_number, 'مدى / شبكة', 'سفري',
      '60.00', '0.00', '9.00', '69.00', '0.00', '69.00', 'INV-2026-00022', 'سارة',
    ]);
    expect(byNumber.get(SALE_SPLIT.invoice_number)?.slice(5, 13)).toEqual(['مقسم', 'محلي', '13.91', '0.00', '2.09', '16.00', '10.00', '6.00']);
    // A document from before the choice (2026-12-15) leaves the cell empty.
    expect(byNumber.get('INV-2026-00030')?.[6]).toBe('');
    // The formula stays text; the time is Riyadh's, as a spreadsheet reads it.
    expect(byNumber.get('INV-2026-00030')?.slice(1, 4)).toEqual(['فاتورة بيع (388)', '2026-12-06 20:18', `'=HYPERLINK("http://x","y")`]);
  });

  it("takes the filters on screen", async () => {
    catchFiles();
    const { onExportInvoices, onNotify } = renderSales();
    await ledgerShown();
    fireEvent.change(screen.getAllByRole('combobox')[2], { target: { value: 'split' } });
    await screen.findByText(SALE_SPLIT.invoice_number);
    fireEvent.click(exportButton());
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('تم تصدير 1 فاتورة'));
    expect(onExportInvoices).toHaveBeenCalledWith({ payment: 'split' });
  });

  it('says when the file was cut, and how to get the rest', async () => {
    catchFiles();
    const { onNotify } = renderSales({ exportLimit: 2 });
    await ledgerShown();
    fireEvent.click(exportButton());
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('الملف فيه أول 2 فاتورة من 4، ضيّق الفترة لتصدير الباقي'));
  });

  it('saves no empty file', async () => {
    const files = catchFiles();
    const { onNotify } = renderSales({ server: [] });
    await screen.findByText('لا توجد فواتير مبيعات مطابقة');
    fireEvent.click(exportButton());
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('لا توجد فواتير مطابقة للتصدير', 'error'));
    expect(files).toHaveLength(0);
  });
});

describe('in English', () => {
  it('shows the same screen in English', async () => {
    renderSales({ lang: 'en' });
    await ledgerShown();
    expect(screen.getByText('Net Sales')).toBeTruthy();
    expect(row(CREDIT.invoice_number).textContent).toContain(`Return for ${SALE_OLD.invoice_number}`);
    fireEvent.click(tab('Customers Directory'));
    expect(screen.getByText('Customer Name')).toBeTruthy();
  });
});
