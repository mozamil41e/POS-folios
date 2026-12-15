// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PurchasesView } from '../../src/features/purchases/PurchasesView.tsx';
import type { AuthUser, Language, Product, Purchase, Supplier } from '../../shared/types.ts';
import { riyadhToday } from '../../shared/dates.ts';
import { PRODUCT, admin, callback, fakePurchases, makeUser, resolves, withQueries } from './fixtures.ts';

// R4.6c: what the purchases screen does, written before it was split into
// src/features/purchases and kept green after. Owner, 2026-12-15: the
// invoices, their figures and the suppliers' totals come from the server
// (onLoadPurchases, onLoadPurchaseSummary, onLoadSupplierTotals, played here
// by fakePurchases over the purchases given); the tests of the search, the
// filters and the suppliers changed with it, the rest only wait for the page.

afterEach(() => {
  vi.restoreAllMocks();
});

const supplier = (id: number, name_ar: string, extra: Partial<Supplier> = {}): Supplier => ({
  id,
  name_ar,
  name_en: `${name_ar} EN`,
  vat_number: '',
  cr_number: '',
  phone: '',
  email: '',
  address_ar: '',
  created_at: '2026-11-01T08:00:00.000Z',
  ...extra,
});
const MEAT = supplier(1, 'ملحمة الرياض', { vat_number: '300000000000011', phone: '0501111111', email: 'meat@example.test', address_ar: 'الرياض' });
const VEG = supplier(2, 'خضار الشمال');
const SUPPLIERS = [MEAT, VEG];

const RICE: Product = { ...PRODUCT, id: 31, sku: 'RICE-10', name_ar: 'أرز 10 كجم', name_en: 'Rice 10kg', cost_price: 40, tax_rate: 15, stock_qty: 6 };
const WATER: Product = { ...PRODUCT, id: 32, sku: 'WATER-1', name_ar: 'ماء', name_en: 'Water', cost_price: 1.25, tax_rate: 0, stock_qty: 100 };
const PRODUCTS = [RICE, WATER];

const purchase = (id: number, extra: Partial<Purchase>): Purchase => ({
  id,
  purchase_number: `PO-2026-0000${id}`,
  supplier_id: MEAT.id,
  supplier_name: MEAT.name_ar,
  supplier_vat: MEAT.vat_number,
  supplier_invoice_no: `S-${id}`,
  payment_status: 'paid',
  paid_amount: 115,
  subtotal: 100,
  vat_total: 15,
  grand_total: 115,
  notes: '',
  received_at: '2026-11-29T08:00:00.000Z',
  created_at: '2026-11-29T08:00:00.000Z',
  status: 'active',
  void_reason: '',
  voided_at: null,
  voided_by: null,
  voided_by_name: null,
  items: [{ product_id: RICE.id, sku: RICE.sku, name_ar: RICE.name_ar, name_en: RICE.name_en, qty: 2.5, unit_cost: 40, tax_rate: 15, line_subtotal: 100, line_vat: 15, line_total: 115 }],
  ...extra,
});
const PAID = purchase(1, {});
const CREDIT = purchase(2, { supplier_id: VEG.id, supplier_name: VEG.name_ar, supplier_vat: '', supplier_invoice_no: '', payment_status: 'credit', paid_amount: 0, subtotal: 200, vat_total: 30, grand_total: 230 });
const PARTIAL = purchase(3, { payment_status: 'partial', paid_amount: 50, subtotal: 80, vat_total: 12, grand_total: 92 });
const PURCHASES = [PAID, CREDIT, PARTIAL];
// Voided (owner, 2026-12-12): counted nowhere, owed nothing.
const VOIDED = purchase(4, {
  payment_status: 'credit',
  paid_amount: 0,
  subtotal: 1000,
  vat_total: 150,
  grand_total: 1150,
  status: 'void',
  void_reason: 'أُدخلت مرتين',
  voided_at: '2026-11-30T09:00:00.000Z',
  voided_by: 1,
  voided_by_name: 'مدير المطعم',
});

async function renderPurchases(
  options: { user?: AuthUser; lang?: Language; ok?: boolean; suppliers?: Supplier[]; purchases?: Purchase[]; products?: Product[]; pageSize?: number } = {}
) {
  const ok = options.ok ?? true;
  const handlers = {
    // What the server holds.
    ...fakePurchases(options.purchases ?? PURCHASES),
    onCreatePurchase: resolves(ok),
    onPayPurchase: resolves(ok),
    onVoidPurchase: resolves(ok),
    onCreateSupplier: resolves(ok ? 7 : 0),
    onNotify: callback(),
  };
  render(
    withQueries()(
      <PurchasesView
        lang={options.lang ?? 'ar'}
        currentUser={options.user ?? admin()}
        products={options.products ?? PRODUCTS}
        suppliers={options.suppliers ?? SUPPLIERS}
        pageSize={options.pageSize}
        {...handlers}
      />
    )
  );
  // The first page and the figures have come.
  const loading = options.lang === 'en' ? 'Searching the purchase invoices...' : 'جاري البحث في فواتير المشتريات...';
  await waitFor(() => {
    expect(screen.queryByText(loading)).toBeNull();
    expect(screen.getByText(options.lang === 'en' ? /^Invoices: / : /^عدد الفواتير: /)).toBeTruthy();
  });
  return handlers;
}

const tab = (name: string) => screen.getByText(name).closest('button')!;
const row = (text: string) => screen.getByText(text).closest('tr')!;
// The control next to its label (the screen before R4.6c did not link them all).
const field = (label: string) =>
  within(screen.getByRole('dialog')).getByText(label, { selector: 'label' }).parentElement!.querySelector('input, select') as HTMLInputElement;
const figure = (label: string) => screen.getByText(label).parentElement!.textContent ?? '';
const dialog = () => screen.getByRole('dialog');

describe('the summary and the invoices', () => {
  it('adds up the purchases, the input VAT, what is still owed, and the suppliers', async () => {
    const { onLoadPurchases, onLoadPurchaseSummary } = await renderPurchases();
    // Every invoice, the first page: nothing filtered.
    expect(onLoadPurchases).toHaveBeenCalledWith({ page: 1, pageSize: 10 });
    expect(onLoadPurchaseSummary).toHaveBeenCalledWith({});
    // 115 + 230 + 92 = 437; VAT 15 + 30 + 12 = 57; owed 0 + 230 + 42 = 272
    expect(figure('إجمالي المشتريات')).toMatch(/437\.00/);
    expect(figure('إجمالي المشتريات')).toContain('عدد الفواتير: 3');
    expect(figure('ضريبة المدخلات (15%)')).toMatch(/57\.00/);
    expect(figure('ذمم الموردين المستحقة')).toMatch(/272\.00/);
    expect(figure('الموردون المسجلون')).toContain('2');
  });

  it('shows each invoice with its supplier, totals, what is due and its state', async () => {
    await renderPurchases();
    const partial = row(PARTIAL.purchase_number).textContent ?? '';
    expect(partial).toContain(MEAT.name_ar);
    expect(partial).toContain('S-3');
    expect(partial).toMatch(/92\.00/);
    expect(partial).toMatch(/42\.00/); // still due
    expect(partial).toContain('جزئي');
    expect(row(CREDIT.purchase_number).textContent).toContain('—'); // no supplier invoice number
    expect(row(CREDIT.purchase_number).textContent).toContain('آجل');
    expect(row(PAID.purchase_number).textContent).toContain('مدفوعة');
  });

  it('searches by PO number, supplier or supplier invoice, and filters by payment state', async () => {
    const { onLoadPurchases, onLoadPurchaseSummary } = await renderPurchases();
    const search = screen.getByPlaceholderText('ابحث برقم أمر الشراء أو المورد...');
    fireEvent.change(search, { target: { value: 'خ' } });
    fireEvent.change(search, { target: { value: 'خضار' } });
    await waitFor(() => expect(screen.queryByText(PAID.purchase_number)).toBeNull());
    expect(screen.getByText(CREDIT.purchase_number)).toBeTruthy();
    // Sent once the typing stopped, never letter by letter; the figures follow the same search.
    expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, q: 'خضار' });
    expect(onLoadPurchases).not.toHaveBeenCalledWith(expect.objectContaining({ q: 'خ' }));
    await waitFor(() => expect(onLoadPurchaseSummary).toHaveBeenLastCalledWith({ q: 'خضار' }));
    await waitFor(() => expect(figure('إجمالي المشتريات')).toMatch(/230\.00/));
    fireEvent.change(search, { target: { value: 'لا شيء' } });
    expect(await screen.findByText('لا توجد فواتير مشتريات مطابقة')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    expect(await screen.findByText(PAID.purchase_number)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'آجل' }));
    await waitFor(() => expect(screen.queryByText(PARTIAL.purchase_number)).toBeNull());
    expect(screen.getByText(CREDIT.purchase_number)).toBeTruthy();
    expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, status: 'credit' });
    fireEvent.click(screen.getByRole('button', { name: 'جزئي' }));
    await waitFor(() => expect(screen.queryByText(CREDIT.purchase_number)).toBeNull());
    expect(screen.getByText(PARTIAL.purchase_number)).toBeTruthy();
    await waitFor(() => expect(figure('ذمم الموردين المستحقة')).toMatch(/42\.00/));
  });

  it('asks for the period as business days ending today, with the figures', async () => {
    const { onLoadPurchases, onLoadPurchaseSummary } = await renderPurchases();
    const today = riyadhToday();
    const period = screen.getByRole('combobox', { name: 'الفترة' });
    fireEvent.change(period, { target: { value: 'today' } });
    await waitFor(() => expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, from: today, to: today }));
    await waitFor(() => expect(onLoadPurchaseSummary).toHaveBeenLastCalledWith({ from: today, to: today }));
    fireEvent.change(period, { target: { value: 'month' } });
    await waitFor(() => expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 10, from: `${today.slice(0, 8)}01`, to: today }));
    fireEvent.change(period, { target: { value: 'all' } });
    await waitFor(() => expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 10 }));
  });

  it('pages through the server, and goes back to the first page when a filter changes', async () => {
    const many = Array.from({ length: 5 }, (_, i) => purchase(10 + i, {}));
    const { onLoadPurchases } = await renderPurchases({ purchases: many, pageSize: 2 });
    expect(screen.getByText(many[4].purchase_number)).toBeTruthy();
    expect(screen.queryByText(many[2].purchase_number)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(await screen.findByText(many[2].purchase_number)).toBeTruthy();
    expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 2, pageSize: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'مدفوعة' }));
    await waitFor(() => expect(onLoadPurchases).toHaveBeenLastCalledWith({ page: 1, pageSize: 2, status: 'paid' }));
  });

  it('says when the invoices could not be loaded', async () => {
    render(
      withQueries()(
        <PurchasesView
          lang="ar"
          currentUser={admin()}
          products={PRODUCTS}
          suppliers={SUPPLIERS}
          onLoadPurchases={resolves(null)}
          onLoadPurchaseSummary={resolves(null)}
          onLoadSupplierTotals={resolves(null)}
          onCreatePurchase={resolves(true)}
          onPayPurchase={resolves(true)}
          onVoidPurchase={resolves(true)}
          onCreateSupplier={resolves(0)}
          onNotify={callback()}
        />
      )
    );
    expect(await screen.findByText('تعذّر تحميل فواتير المشتريات، حاول مرة أخرى')).toBeTruthy();
    expect(figure('إجمالي المشتريات')).toContain('—');
  });

  it('lists the suppliers with what each supplied and is still owed, from every invoice', async () => {
    const { onLoadSupplierTotals } = await renderPurchases({ purchases: [...PURCHASES, VOIDED], suppliers: [...SUPPLIERS, supplier(7, 'مخبز الحي')] });
    fireEvent.click(tab('دليل الموردين'));
    await waitFor(() => expect(row(MEAT.name_ar).textContent).toMatch(/207\.00/)); // 115 + 92, the void 1,150 left out
    expect(onLoadSupplierTotals).toHaveBeenCalledTimes(1);
    const meat = row(MEAT.name_ar).textContent ?? '';
    expect(meat).toContain(MEAT.vat_number);
    expect(meat).toContain(MEAT.email);
    expect(meat).toMatch(/42\.00/); // still owed: 0 + 42
    const veg = row(VEG.name_ar).textContent ?? '';
    expect(veg).toContain('—'); // no VAT number
    expect(veg.match(/230\.00/g)).toHaveLength(2); // supplied 230, all of it owed
    // A supplier without an invoice has supplied nothing.
    expect(row('مخبز الحي').textContent?.match(/0\.00/g)).toHaveLength(2);
    expect(screen.getByRole('columnheader', { name: 'المستحق' })).toBeTruthy();
  });
});

describe('the buttons follow the permissions', () => {
  it('lets purchases.view look at an invoice but not pay it', async () => {
    await renderPurchases({ user: makeUser(['purchases.view']) });
    expect(screen.queryByRole('button', { name: '+ فاتورة شراء جديدة' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ إضافة مورد' })).toBeNull();
    fireEvent.click(within(row(CREDIT.purchase_number)).getByRole('button', { name: /التفاصيل/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'تأكيد السداد' })).toBeNull();
  });
});

describe('a new purchase invoice', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
  const addItem = () => fireEvent.click(within(dialog()).getByRole('button', { name: /إضافة صنف/ }));
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'اعتماد فاتورة الشراء وتوريد المخزون' }));
  const lineRow = (name: string) => within(dialog()).getByText(name).closest('tr')!;

  it('cannot be saved without a line', async () => {
    await renderPurchases();
    open();
    expect(within(dialog()).getByText('أضف الأصناف المستلمة لتسجيل فاتورة الشراء')).toBeTruthy();
    expect((within(dialog()).getByRole('button', { name: 'اعتماد فاتورة الشراء وتوريد المخزون' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Owner, 2026-12-14: no sample quantity of 10; the quantity is typed. Owner,
  // 2026-12-15: the price starts at 0 too, never the product's cost.
  it('adds a product priced 0 with its quantity empty, sends nothing empty, and adds one more when added again', async () => {
    const { onCreatePurchase, onNotify } = await renderPurchases();
    open();
    addItem();
    const inputs = () => within(lineRow(RICE.name_ar)).getAllByRole('spinbutton') as HTMLInputElement[];
    expect(inputs()[0].value).toBe('');
    expect(inputs()[1].value).toBe('0');
    // The browser stops at the empty quantity; past it, the form itself refuses (it would go as 1).
    fireEvent.submit(dialog().querySelector('form')!);
    expect(onNotify).toHaveBeenCalledWith('اكتب كمية كل صنف في الفاتورة', 'error');
    expect(onCreatePurchase).not.toHaveBeenCalled();
    fireEvent.change(inputs()[1], { target: { value: '46' } });
    fireEvent.change(inputs()[0], { target: { value: '10' } });
    // 10 × 46 = 460.00
    expect(lineRow(RICE.name_ar).textContent).toContain('460.00');
    addItem();
    expect(inputs()[0].value).toBe('11');
    expect(dialog().textContent).toMatch(/506\.00/);
  });

  it('sends the supplier, the payment state and every line as typed, then closes and asks the invoices again', async () => {
    const { onCreatePurchase, onLoadPurchases } = await renderPurchases();
    const pages = onLoadPurchases.mock.calls.length;
    open();
    // A supplier's tax invoice with its prices before VAT: the switch is turned off.
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ }));
    fireEvent.change(field('المورد'), { target: { value: String(VEG.id) } });
    fireEvent.change(field('رقم فاتورة المورد'), { target: { value: 'VEG-77' } });
    addItem(); // rice
    fireEvent.change(within(dialog()).getByLabelText('الصنف المستلم'), { target: { value: String(WATER.id) } }); // the product picker
    addItem(); // water
    const rice = within(lineRow(RICE.name_ar)).getAllByRole('spinbutton') as HTMLInputElement[];
    fireEvent.change(rice[0], { target: { value: '3' } });
    fireEvent.change(rice[1], { target: { value: '38.5' } });
    const water = within(lineRow(WATER.name_ar)).getAllByRole('spinbutton') as HTMLInputElement[];
    fireEvent.change(water[0], { target: { value: '10' } });
    fireEvent.change(water[1], { target: { value: '1.25' } });
    fireEvent.change(within(dialog()).getByPlaceholderText('ملاحظات التوريد (اختياري)...'), { target: { value: 'تسليم صباحي' } });
    // 3 × 38.5 = 115.50 and 10 × 1.25 = 12.50: net 128.00, VAT 17.33 (15% on the rice only), total 145.33
    expect(dialog().textContent).toMatch(/128\.00/);
    expect(dialog().textContent).toMatch(/17\.33/);
    expect(dialog().textContent).toMatch(/145\.33/);
    save();
    await waitFor(() =>
      expect(onCreatePurchase).toHaveBeenCalledWith({
        supplier_id: VEG.id,
        supplier_invoice_no: 'VEG-77',
        payment_status: 'paid',
        paid_amount: 0,
        notes: 'تسليم صباحي',
        prices_include_vat: false,
        items: [
          { product_id: RICE.id, qty: 3, unit_cost: 38.5, tax_rate: 15 },
          { product_id: WATER.id, qty: 10, unit_cost: 1.25, tax_rate: 0 },
        ],
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(onLoadPurchases.mock.calls.length).toBeGreaterThan(pages));
  });

  // Owner, 2026-12-12 (option 1b): prices as the supplier's invoice shows them, VAT included by default.
  it('takes the prices with VAT by default and takes the VAT out of them', async () => {
    const { onCreatePurchase } = await renderPurchases();
    open();
    expect((within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog()).getByText('سعر الوحدة شامل الضريبة')).toBeTruthy();
    addItem(); // rice, 15%
    const rice = within(lineRow(RICE.name_ar)).getAllByRole('spinbutton') as HTMLInputElement[];
    fireEvent.change(rice[0], { target: { value: '3' } });
    fireEvent.change(rice[1], { target: { value: '10' } });
    // 3 × 10.00 = 30.00 with VAT: VAT 30 × 15 / 115 = 3.91, net 26.09 (the server's numbers)
    expect(lineRow(RICE.name_ar).textContent).toContain('30.00');
    expect(dialog().textContent).toMatch(/26\.09/);
    expect(dialog().textContent).toMatch(/3\.91/);
    save();
    await waitFor(() =>
      expect(onCreatePurchase).toHaveBeenCalledWith(
        expect.objectContaining({ prices_include_vat: true, items: [{ product_id: RICE.id, qty: 3, unit_cost: 10, tax_rate: 15 }] })
      )
    );
  });

  it('sends the amount paid up front for a partial payment, and stays open when refused', async () => {
    const { onCreatePurchase } = await renderPurchases({ ok: false });
    open();
    addItem();
    fireEvent.change(within(lineRow(RICE.name_ar)).getAllByRole('spinbutton')[0], { target: { value: '10' } });
    fireEvent.change(within(lineRow(RICE.name_ar)).getAllByRole('spinbutton')[1], { target: { value: '46' } });
    fireEvent.change(field('حالة السداد'), { target: { value: 'partial' } });
    const upFront = within(dialog()).getByText('المبلغ المدفوع مقدماً (ر.س):').parentElement!.querySelector('input')!;
    fireEvent.change(upFront, { target: { value: '100' } });
    save();
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalledWith(expect.objectContaining({ payment_status: 'partial', paid_amount: 100 })));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  // Owner, 2026-12-15 (option 1a): a price left at 0 would bring the average
  // cost down and owe the supplier nothing, so it is saved only as a free item.
  it('asks before saving a line still priced 0, stays to edit on No and saves it as free on Yes', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onCreatePurchase } = await renderPurchases();
    open();
    addItem(); // rice
    fireEvent.change(within(dialog()).getByLabelText('الصنف المستلم'), { target: { value: String(WATER.id) } });
    addItem(); // water
    fireEvent.change(within(lineRow(RICE.name_ar)).getAllByRole('spinbutton')[0], { target: { value: '2' } });
    fireEvent.change(within(lineRow(RICE.name_ar)).getAllByRole('spinbutton')[1], { target: { value: '46' } });
    fireEvent.change(within(lineRow(WATER.name_ar)).getAllByRole('spinbutton')[0], { target: { value: '5' } });
    save();
    await waitFor(() =>
      expect(ask).toHaveBeenCalledWith(
        `يوجد صنف سعره 0: هل هو مجاني من المورد؟\n\nسعر الوحدة 0 في: ⁨${WATER.name_ar}⁩. احفظ إن كان مجانياً (بونص)، أو ارجع واكتب سعره.`
      )
    );
    expect(onCreatePurchase).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((within(lineRow(WATER.name_ar)).getAllByRole('spinbutton')[0] as HTMLInputElement).value).toBe('5');

    ask.mockReturnValue(true);
    save();
    await waitFor(() =>
      expect(onCreatePurchase).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [
            { product_id: RICE.id, qty: 2, unit_cost: 46, tax_rate: 15 },
            { product_id: WATER.id, qty: 5, unit_cost: 0, tax_rate: 0 },
          ],
        })
      )
    );
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks nothing when every line has its price', async () => {
    const ask = vi.spyOn(window, 'confirm');
    const { onCreatePurchase } = await renderPurchases();
    open();
    // Prices before VAT: the line starts at 0 there too.
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /الأسعار شاملة الضريبة/ }));
    addItem();
    const rice = within(lineRow(RICE.name_ar)).getAllByRole('spinbutton') as HTMLInputElement[];
    expect(rice[1].value).toBe('0');
    fireEvent.change(rice[0], { target: { value: '1' } });
    fireEvent.change(rice[1], { target: { value: '40' } });
    save();
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalledTimes(1));
    expect(ask).not.toHaveBeenCalled();
  });

  it('removes a line', async () => {
    await renderPurchases();
    open();
    addItem();
    fireEvent.click(within(lineRow(RICE.name_ar)).getByRole('button'));
    expect(within(dialog()).getByText('أضف الأصناف المستلمة لتسجيل فاتورة الشراء')).toBeTruthy();
  });

  // The kind filter beside the product list (owner, 2026-12-13): a quicker way to the product among many.
  describe('the kind filter', () => {
    const kindSelect = () => within(dialog()).getByLabelText('النوع') as HTMLSelectElement;
    const productSelect = () => within(dialog()).getByLabelText('الصنف المستلم') as HTMLSelectElement;
    const listed = () => [...productSelect().querySelectorAll('option')].map((o) => o.textContent);
    // Rice is a stocked product, water a raw material here.
    const products = [RICE, { ...WATER, kind: 'raw' as const }];

    it('lists every product at first, with how many of each kind', async () => {
      await renderPurchases({ products });
      open();
      expect([...kindSelect().querySelectorAll('option')].map((o) => o.textContent)).toEqual(['الكل (2)', 'صنف مخزني (1)', 'مادة خام (1)']);
      expect(kindSelect().value).toBe('all');
      expect(listed()).toHaveLength(2);
    });

    it('lists only the kind chosen, offers its first product, and keeps the lines already added', async () => {
      await renderPurchases({ products });
      open();
      addItem();
      expect(lineRow(RICE.name_ar)).toBeTruthy();
      fireEvent.change(kindSelect(), { target: { value: 'raw' } });
      expect(listed()).toEqual([`ماء (WATER-1) — المخزون: 100`]);
      expect(productSelect().value).toBe(String(WATER.id));
      addItem();
      // Rice stays; water is added beside it.
      expect(lineRow(RICE.name_ar)).toBeTruthy();
      expect(lineRow(WATER.name_ar)).toBeTruthy();
      fireEvent.change(kindSelect(), { target: { value: 'all' } });
      expect(listed()).toHaveLength(2);
    });

    it('says when there is no product of that kind, and adds nothing', async () => {
      await renderPurchases({ products: [RICE] });
      open();
      fireEvent.change(kindSelect(), { target: { value: 'raw' } });
      expect(listed()).toEqual(['لا توجد أصناف من هذا النوع']);
      const add = within(dialog()).getByRole('button', { name: /إضافة صنف/ }) as HTMLButtonElement;
      expect(add.disabled).toBe(true);
      fireEvent.click(add);
      expect(within(dialog()).getByText('أضف الأصناف المستلمة لتسجيل فاتورة الشراء')).toBeTruthy();
    });
  });
});

describe('paying a supplier', () => {
  const openDetails = (po: Purchase) => fireEvent.click(within(row(po.purchase_number)).getByRole('button', { name: /التفاصيل/ }));

  it('shows the lines and the totals, and offers what is still due', async () => {
    await renderPurchases();
    openDetails(PARTIAL);
    expect(dialog().textContent).toContain(PARTIAL.purchase_number);
    expect(dialog().textContent).toContain(RICE.name_ar);
    expect(dialog().textContent).toMatch(/92\.00/);
    expect(dialog().textContent).toMatch(/50\.00/);
    expect((within(dialog()).getByRole('spinbutton') as HTMLInputElement).value).toBe('42.00');
  });

  it('records the payment, closes, and asks the invoices and the figures again', async () => {
    const { onPayPurchase, onLoadPurchases, onLoadPurchaseSummary } = await renderPurchases();
    const [pages, figures] = [onLoadPurchases.mock.calls.length, onLoadPurchaseSummary.mock.calls.length];
    openDetails(CREDIT);
    fireEvent.change(within(dialog()).getByRole('spinbutton'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد السداد' }));
    await waitFor(() => expect(onPayPurchase).toHaveBeenCalledWith(CREDIT.id, 100));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(onLoadPurchases.mock.calls.length).toBeGreaterThan(pages));
    await waitFor(() => expect(onLoadPurchaseSummary.mock.calls.length).toBeGreaterThan(figures));
  });

  it('asks nothing again when the payment is refused', async () => {
    const { onPayPurchase, onLoadPurchases } = await renderPurchases({ ok: false });
    const pages = onLoadPurchases.mock.calls.length;
    openDetails(CREDIT);
    fireEvent.change(within(dialog()).getByRole('spinbutton'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد السداد' }));
    await waitFor(() => expect(onPayPurchase).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onLoadPurchases.mock.calls.length).toBe(pages);
  });

  it('offers no payment on a paid invoice', async () => {
    await renderPurchases();
    openDetails(PAID);
    expect(screen.queryByRole('button', { name: 'تأكيد السداد' })).toBeNull();
  });
});

describe('a new supplier', () => {
  it('sends the supplier as typed, then the next purchase starts with it', async () => {
    const { onCreateSupplier } = await renderPurchases({ suppliers: [...SUPPLIERS, supplier(7, 'مخبز الحي')] });
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة مورد' }));
    fireEvent.change(field('اسم المورد (عربي)'), { target: { value: 'مخبز الحي' } });
    fireEvent.change(field('الرقم الضريبي'), { target: { value: '300000000000093' } });
    fireEvent.change(field('رقم الهاتف'), { target: { value: '0509999999' } });
    fireEvent.change(field('العنوان'), { target: { value: 'جدة' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ المورد' }));
    await waitFor(() =>
      expect(onCreateSupplier).toHaveBeenCalledWith({
        name_ar: 'مخبز الحي',
        name_en: '',
        vat_number: '300000000000093',
        cr_number: '',
        phone: '0509999999',
        email: '',
        address_ar: 'جدة',
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
    expect(field('المورد').value).toBe('7');
  });

  // The owner's formats (2026-12-06; the server refuses the same).
  it('shows Arabic in the English name at once, the other formats once saved, and sends nothing wrong', async () => {
    const { onCreateSupplier } = await renderPurchases();
    fireEvent.click(screen.getByRole('button', { name: '+ إضافة مورد' }));
    const errorOf = (label: string) => {
      const note = field(label).getAttribute('aria-describedby');
      return note ? (document.getElementById(note)?.textContent ?? '') : '';
    };
    fireEvent.change(field('اسم المورد (عربي)'), { target: { value: 'Bakery' } });
    fireEvent.change(field('اسم المورد (إنجليزي)'), { target: { value: 'مخبز' } });
    fireEvent.change(field('السجل التجاري'), { target: { value: '12345' } });
    fireEvent.change(field('رقم الهاتف'), { target: { value: '05-0١٢٣' } });
    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'sales@bakery' } });
    expect(errorOf('اسم المورد (إنجليزي)')).toBe('بالحروف الإنجليزية فقط، دون حروف عربية');
    expect(errorOf('اسم المورد (عربي)')).toBe('');
    expect(field('رقم الهاتف').value).toBe('050123');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ المورد' }));
    expect(errorOf('اسم المورد (عربي)')).toBe('يجب أن يحتوي على حروف عربية');
    expect(errorOf('السجل التجاري')).toBe('يجب أن يكون 10 أرقام');
    expect(errorOf('رقم الهاتف')).toBe('أرقام فقط، من 9 إلى 10 خانات');
    expect(errorOf('البريد الإلكتروني')).toBe('صيغة البريد غير صحيحة، مثل name@example.com');
    expect(onCreateSupplier).not.toHaveBeenCalled();

    fireEvent.change(field('اسم المورد (عربي)'), { target: { value: 'مخبز Bakery' } });
    fireEvent.change(field('اسم المورد (إنجليزي)'), { target: { value: 'Bakery' } });
    fireEvent.change(field('السجل التجاري'), { target: { value: '١٠١٠١٢٣٤٥٦' } });
    fireEvent.change(field('رقم الهاتف'), { target: { value: '0501234567' } });
    fireEvent.change(field('البريد الإلكتروني'), { target: { value: 'sales@bakery.sa' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'حفظ المورد' }));
    await waitFor(() =>
      expect(onCreateSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ name_ar: 'مخبز Bakery', name_en: 'Bakery', cr_number: '1010123456', phone: '0501234567', email: 'sales@bakery.sa' })
      )
    );
  });

  // Owner, 2026-12-06: as "+ عميل جديد" in a sale, a supplier can be added
  // without leaving the purchase invoice being typed.
  const windows = () => screen.getAllByRole('dialog');
  const top = () => windows()[windows().length - 1];
  const invoiceField = (label: string) =>
    within(windows()[0]).getByText(label, { selector: 'label' }).parentElement!.querySelector('input, select') as HTMLInputElement;

  it('is added from inside a purchase invoice, chosen for it, and what was typed stays', async () => {
    const { onCreateSupplier, onCreatePurchase } = await renderPurchases({ suppliers: [...SUPPLIERS, supplier(7, 'مخبز الحي')] });
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
    fireEvent.change(field('رقم فاتورة المورد'), { target: { value: 'B-1' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: /إضافة صنف/ }));

    fireEvent.click(within(dialog()).getByRole('button', { name: '+ مورد جديد' }));
    expect(windows()).toHaveLength(2);
    expect(within(top()).getByRole('heading').textContent).toContain('مورد');
    const name = within(top()).getByText('اسم المورد (عربي)', { selector: 'label' }).parentElement!.querySelector('input')!;
    fireEvent.change(name, { target: { value: 'مخبز الحي' } });
    fireEvent.click(within(top()).getByRole('button', { name: 'حفظ المورد' }));
    await waitFor(() => expect(onCreateSupplier).toHaveBeenCalledWith(expect.objectContaining({ name_ar: 'مخبز الحي' })));
    await waitFor(() => expect(windows()).toHaveLength(1));

    expect(invoiceField('المورد').value).toBe('7');
    expect(invoiceField('رقم فاتورة المورد').value).toBe('B-1');
    expect(within(dialog()).getByText(RICE.name_ar)).toBeTruthy();
    const rice = within(within(dialog()).getByText(RICE.name_ar).closest('tr')!).getAllByRole('spinbutton');
    fireEvent.change(rice[0], { target: { value: '10' } });
    fireEvent.change(rice[1], { target: { value: '46' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'اعتماد فاتورة الشراء وتوريد المخزون' }));
    await waitFor(() => expect(onCreatePurchase).toHaveBeenCalledWith(expect.objectContaining({ supplier_id: 7, supplier_invoice_no: 'B-1' })));
  });

  it('leaves the purchase invoice as it was when the new supplier window is closed', async () => {
    const { onCreateSupplier } = await renderPurchases();
    fireEvent.click(screen.getByRole('button', { name: '+ فاتورة شراء جديدة' }));
    fireEvent.change(field('المورد'), { target: { value: String(VEG.id) } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '+ مورد جديد' }));
    fireEvent.click(within(top()).getByRole('button', { name: 'إلغاء' }));

    expect(windows()).toHaveLength(1);
    expect(invoiceField('المورد').value).toBe(String(VEG.id));
    expect(onCreateSupplier).not.toHaveBeenCalled();
  });
});

describe('in English', () => {
  it('shows the same screen in English', async () => {
    await renderPurchases({ lang: 'en' });
    expect(screen.getByText('Total Purchases')).toBeTruthy();
    expect(row(CREDIT.purchase_number).textContent).toContain('Credit');
    fireEvent.click(tab('Suppliers Directory'));
    expect(screen.getByText('Supplier Name')).toBeTruthy();
  });
});

describe('voiding an invoice (owner, 2026-12-12)', () => {
  const openDetails = (po: Purchase) => fireEvent.click(within(row(po.purchase_number)).getByRole('button', { name: /التفاصيل/ }));

  it('marks a void invoice, owes nothing on it, and leaves it out of every figure', async () => {
    await renderPurchases({ purchases: [...PURCHASES, VOIDED] });
    // The same figures as without it: 437, 57 and 272.
    expect(figure('إجمالي المشتريات')).toMatch(/437\.00/);
    expect(figure('ضريبة المدخلات (15%)')).toMatch(/57\.00/);
    expect(figure('ذمم الموردين المستحقة')).toMatch(/272\.00/);
    const voided = row(VOIDED.purchase_number).textContent ?? '';
    expect(voided).toContain('ملغاة');
    expect(voided).not.toContain('آجل');

    fireEvent.click(screen.getByRole('button', { name: 'آجل' }));
    await waitFor(() => expect(screen.queryByText(VOIDED.purchase_number)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'ملغاة' }));
    expect(await screen.findByText(VOIDED.purchase_number)).toBeTruthy();
    expect(screen.queryByText(CREDIT.purchase_number)).toBeNull();
    // Under "void" the figures count nothing.
    await waitFor(() => expect(figure('إجمالي المشتريات')).toContain('عدد الفواتير: 0'));
  });

  it('shows why, who and when on a void invoice, with no payment and no second void', async () => {
    await renderPurchases({ purchases: [VOIDED] });
    openDetails(VOIDED);
    expect(dialog().textContent).toContain('فاتورة ملغاة');
    expect(dialog().textContent).toContain('أُدخلت مرتين');
    expect(dialog().textContent).toContain('ألغاها مدير المطعم');
    expect(screen.queryByRole('button', { name: 'تأكيد السداد' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'إلغاء الفاتورة' })).toBeNull();
  });

  it('asks for a reason, says what a void does, then voids, closes and asks the invoices again', async () => {
    const { onVoidPurchase, onLoadPurchases } = await renderPurchases();
    const pages = onLoadPurchases.mock.calls.length;
    openDetails(CREDIT);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'إلغاء الفاتورة' }));
    expect(dialog().textContent).toContain('تخرج كمياتها من المخزون');
    const confirm = within(dialog()).getByRole('button', { name: 'تأكيد إلغاء الفاتورة' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog()).getByLabelText('سبب الإلغاء (3 أحرف على الأقل)'), { target: { value: '  مورد خاطئ  ' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(onVoidPurchase).toHaveBeenCalledWith(CREDIT.id, 'مورد خاطئ'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(onLoadPurchases.mock.calls.length).toBeGreaterThan(pages));
  });

  it('stays open when the void is refused', async () => {
    const { onVoidPurchase } = await renderPurchases({ ok: false });
    openDetails(PAID);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'إلغاء الفاتورة' }));
    fireEvent.change(within(dialog()).getByLabelText('سبب الإلغاء (3 أحرف على الأقل)'), { target: { value: 'كمية خاطئة' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'تأكيد إلغاء الفاتورة' }));
    await waitFor(() => expect(onVoidPurchase).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('offers no void to purchases.view', async () => {
    await renderPurchases({ user: makeUser(['purchases.view']) });
    openDetails(CREDIT);
    expect(screen.queryByRole('button', { name: 'إلغاء الفاتورة' })).toBeNull();
  });
});
