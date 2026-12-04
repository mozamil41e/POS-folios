import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The reports screen's purchases, suppliers and vouchers reports, computed by
// the server (R6.1c, 2026-12-05). Hand-calculated figures over 104 purchases
// and 305 vouchers: the screens load only the latest 100 and 300.
//
// Suppliers, oldest first: مزرعة اللحوم, مورد المشروبات, مورد بلا مشتريات.
//   D0 (before the period): 10 juices from مورد المشروبات at 4.00 + 15% = 46.00, paid; a 99.00 receipt voucher.
//   D1: 101 purchases from مورد المشروبات, 1 juice at 4.00 each: 4.60 (4.00 + 0.60), paid;
//       5 meat from مزرعة اللحوم at 18.00: 103.50 (90.00 + 13.50) on credit, then 50.00 paid on it;
//       301 cash payment vouchers of 10.00 (رواتب) and a 500.00 cash receipt voucher;
//       2 shawarma sales, 23.00 each (20.00 before VAT).
//   D2: 10 meat from مزرعة اللحوم at 18.00: 207.00 (180.00 + 27.00), 100.00 paid;
//       a 1,200.00 bank payment voucher (إيجار) and a 75.00 cash one, voided;
//       the credit note of one shawarma sale (20.00 before VAT).
//
// Over D1–D2: purchases 103, before VAT 674.00, VAT 101.10, total 775.10,
// paid 614.60, still owed 160.50. Vouchers: receipts 500.00, payments 4,210.00
// (3,010.00 cash, 1,200.00 bank). Revenue 40 − 20 + 500 = 520.00; expense
// 674 + 4,210 = 4,884.00.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';
const D3 = '2026-11-22';
const PERIOD = `?from=${D1}&to=${D2}`;

let t: TestApp;
let token: string;
const ids: Record<string, number> = {};
let meatOnD1: number;
let meatOnD2: number;
let saleNumber = '';
let creditNumber = '';

const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const buy = async (supplier: string, product: string, qty: number, unitCost: number, payment: Record<string, unknown> = { payment_status: 'paid' }) =>
  ((
    await must(
      post('/api/purchases', { supplier_id: ids[supplier], supplier_invoice_no: '', notes: '', items: [{ product_id: ids[product], qty, unit_cost: unitCost, tax_rate: 15 }], ...payment }),
      201
    )
  ).body as { purchase: { id: number } }).purchase.id;
const voucher = (body: Record<string, unknown>) =>
  must(post('/api/vouchers', { payment_channel: 'cash', party_name: 'جهة', category: 'عام', notes: '', ...body }), 201);
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = async (day: string) => {
  await t.run('UPDATE purchases SET business_date = ? WHERE business_date NOT IN (?, ?, ?, ?)', [day, D0, D1, D2, D3]);
  await t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?, ?)', [day, D0, D1, D2, D3]);
};
const report = async (name: string, query = PERIOD) => {
  const res = await request(t.app).get(`/api/v1/reports/${name}${query}`).set(bearer(token));
  if (res.status !== 200) throw new Error(`${name} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  const product = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/products', { tax_rate: 15, ...body }), 201)).body as { product: { id: number } }).product.id;
  };
  await product('juice', { sku: 'JUICE', name_ar: 'عصير', sell_price: 11.5, cost_price: 4 });
  await product('meat', { sku: 'MEAT', name_ar: 'لحم', kind: 'raw', sell_price: 0, cost_price: 18 });
  await product('shawarma', { sku: 'SHAW', name_ar: 'شاورما', kind: 'dish', sell_price: 23, cost_price: 9 });
  const supplier = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/suppliers', body), 201)).body as { supplierId: number }).supplierId;
  };
  await supplier('meatSupplier', { name_ar: 'مزرعة اللحوم', vat_number: '300000000000003' });
  await supplier('drinksSupplier', { name_ar: 'مورد المشروبات' });
  await supplier('idleSupplier', { name_ar: 'مورد بلا مشتريات' });

  await buy('drinksSupplier', 'juice', 10, 4);
  await voucher({ voucher_type: 'receipt', amount: 99, voucher_date: D0 });
  await dateToday(D0);

  for (let i = 0; i < 101; i++) await buy('drinksSupplier', 'juice', 1, 4);
  meatOnD1 = await buy('meatSupplier', 'meat', 5, 18, { payment_status: 'credit' });
  await must(post(`/api/purchases/${meatOnD1}/pay`, { amount: 50 }), 200);
  for (let i = 0; i < 301; i++) await voucher({ voucher_type: 'payment', amount: 10, category: 'رواتب', party_name: 'العمال', voucher_date: D1 });
  await voucher({ voucher_type: 'receipt', amount: 500, category: 'إيرادات أخرى', party_name: 'تأجير المساحة', voucher_date: D1 });
  const sell = async () =>
    ((await must(post('/api/invoices', { items: [{ product_id: ids.shawarma, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 }), 201)).body as {
      invoice: { id: number; invoice_number: string };
    }).invoice;
  const sale = await sell();
  saleNumber = sale.invoice_number;
  await sell();
  await dateToday(D1);

  meatOnD2 = await buy('meatSupplier', 'meat', 10, 18, { payment_status: 'partial', paid_amount: 100 });
  await voucher({ voucher_type: 'payment', payment_channel: 'bank', amount: 1200, category: 'إيجار', party_name: 'المالك', voucher_date: D2 });
  await voucher({ voucher_type: 'payment', amount: 75, category: 'صيانة', party_name: 'فني', voucher_date: D2 });
  const voided = (await t.one('SELECT id FROM vouchers WHERE amount = 75')) as { id: number };
  await must(post(`/api/vouchers/${voided.id}/void`, { reason: 'خطأ في المبلغ' }), 200);
  creditNumber = ((await must(post(`/api/invoices/${sale.id}/credit-note`, {}), 201)).body as { invoice: { invoice_number: string } }).invoice.invoice_number;
  await dateToday(D2);
}, 180_000);
afterAll(() => t.cleanup());

describe('purchases and input VAT', () => {
  it('lists every purchase of the period, the latest first, with what is still owed', async () => {
    const data = await report('purchases');
    expect(data.row_count).toBe(103);
    expect(data.rows).toHaveLength(103);
    expect(data.rows[0]).toMatchObject({ id: meatOnD2, business_date: D2, supplier_name: 'مزرعة اللحوم', subtotal: 180, vat_total: 27, grand_total: 207, due: 107 });
    expect(data.rows[1]).toMatchObject({ id: meatOnD1, business_date: D1, subtotal: 90, vat_total: 13.5, grand_total: 103.5, due: 53.5 });
    expect(data.rows[2]).toMatchObject({ supplier_name: 'مورد المشروبات', subtotal: 4, vat_total: 0.6, grand_total: 4.6, due: 0 });
    expect(data.totals).toEqual({ count: 103, subtotal: 674, vat: 101.1, total: 775.1, paid: 614.6, due: 160.5 });
  });

  it('covers every purchase without a period', async () => {
    expect((await report('purchases', '')).totals).toMatchObject({ count: 104, total: 821.1 });
  });
});

describe('suppliers', () => {
  it('sums the purchases per supplier, the largest first', async () => {
    const data = await report('purchases-by-supplier');
    expect(data.rows).toEqual([
      { supplier_id: ids.drinksSupplier, name: 'مورد المشروبات', invoices: 101, subtotal: 404, vat: 60.6, total: 464.6, due: 0 },
      { supplier_id: ids.meatSupplier, name: 'مزرعة اللحوم', invoices: 2, subtotal: 270, vat: 40.5, total: 310.5, due: 160.5 },
    ]);
    expect(data.totals).toEqual({ total: 775.1, paid: 614.6, due: 160.5 });
  });

  it("gives every registered supplier the period's purchases, paid and still owed", async () => {
    const data = await report('supplier-payables');
    expect(data.rows).toEqual([
      { id: ids.idleSupplier, name_ar: 'مورد بلا مشتريات', name_en: 'مورد بلا مشتريات', vat_number: '', invoices: 0, total: 0, paid: 0, due: 0 },
      { id: ids.drinksSupplier, name_ar: 'مورد المشروبات', name_en: 'مورد المشروبات', vat_number: '', invoices: 101, total: 464.6, paid: 464.6, due: 0 },
      { id: ids.meatSupplier, name_ar: 'مزرعة اللحوم', name_en: 'مزرعة اللحوم', vat_number: '300000000000003', invoices: 2, total: 310.5, paid: 150, due: 160.5 },
    ]);
    expect(data.totals).toEqual({ suppliers: 3, invoices: 103, total: 775.1, paid: 614.6, due: 160.5 });
  });
});

describe('vouchers', () => {
  it('lists every voucher, a void one too, and counts only the active ones', async () => {
    const data = await report('vouchers');
    expect(data.row_count).toBe(304);
    expect(data.rows).toHaveLength(304);
    expect(data.rows[0]).toMatchObject({ voucher_date: D2, voucher_type: 'payment', payment_channel: 'cash', amount: 75, status: 'void', void_reason: 'خطأ في المبلغ' });
    expect(data.rows[1]).toMatchObject({ voucher_date: D2, payment_channel: 'bank', amount: 1200, status: 'active', category: 'إيجار', party_name: 'المالك' });
    expect(data.rows[2]).toMatchObject({ voucher_date: D1, voucher_type: 'receipt', amount: 500 });
    expect(data.totals).toEqual({ receipts: 500, payments: 4210, active: 303 });
  });

  it('gives the operating expenses: the active payment vouchers, cash and bank apart', async () => {
    const data = await report('operating-expenses');
    expect(data.row_count).toBe(302);
    expect(data.rows[0]).toEqual({
      id: expect.any(Number),
      voucher_number: expect.stringMatching(/^PAY-/),
      voucher_date: D2,
      category: 'إيجار',
      party_name: 'المالك',
      notes: '',
      payment_channel: 'bank',
      amount: 1200,
    });
    expect(data.rows.some((r: { amount: number }) => r.amount === 75)).toBe(false);
    expect(data.totals).toEqual({ total: 4210, cash: 3010, bank: 1200 });
  });
});

describe('revenues and expenses', () => {
  it('puts sales, returns and receipts against purchases and payments, the lines adding up to the totals', async () => {
    const data = await report('revenues-expenses');
    expect(data.row_count).toBe(409);
    expect(data.rows).toHaveLength(409);
    // The latest day first; on a day: sales, returns, receipts, purchases, payments.
    expect(data.rows.slice(0, 3)).toEqual([
      { kind: 'credit_note', id: expect.any(Number), date: D2, reference: creditNumber, party: expect.any(String), category: '', amount: -20 },
      { kind: 'purchase', id: meatOnD2, date: D2, reference: expect.stringMatching(/^PO-/), party: 'مزرعة اللحوم', category: '', amount: 180 },
      { kind: 'payment', id: expect.any(Number), date: D2, reference: expect.stringMatching(/^PAY-/), party: 'المالك', category: 'إيجار', amount: 1200 },
    ]);
    expect(data.rows.find((r: { reference: string }) => r.reference === saleNumber)).toMatchObject({ kind: 'sale', date: D1, amount: 20 });
    const sum = (kinds: string[]) =>
      Math.round(data.rows.filter((r: { kind: string }) => kinds.includes(r.kind)).reduce((s: number, r: { amount: number }) => s + r.amount, 0) * 100) / 100;
    expect(data.totals).toEqual({ revenue: 520, expense: 4884 });
    expect(sum(['sale', 'credit_note', 'receipt'])).toBe(520);
    expect(sum(['purchase', 'payment'])).toBe(4884);
  });
});

describe('a period with more vouchers than a report sends', () => {
  it('sends the first 5,000 and says how many there are; the totals count them all', async () => {
    // 5,001 copies of the D0 receipt voucher on D3.
    const digit = '(SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
    const columns = 'voucher_type, payment_channel, party_name, category, amount, notes, created_at, status, void_reason, created_by';
    await t.run(
      `INSERT INTO vouchers (voucher_number, voucher_date, ${columns})
       SELECT CONCAT('BULK-', s.n), ?, ${columns}
       FROM vouchers
       CROSS JOIN (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 AS n FROM ${digit} a CROSS JOIN ${digit} b CROSS JOIN ${digit} c CROSS JOIN ${digit} e) s
       WHERE vouchers.voucher_date = ? AND s.n < 5001`,
      [D3, D0]
    );
    const data = await report('vouchers', `?from=${D3}&to=${D3}`);
    expect(data.row_count).toBe(5001);
    expect(data.rows).toHaveLength(5000);
    expect(data.totals).toEqual({ receipts: 495_099, payments: 0, active: 5001 });
  });
});
