import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The sales summary computed by the server (R6.1, first step, 2026-12-01).
// Hand-calculated figures; more than 100 invoices on purpose: the screens only
// load the latest 100, the summary counts them all.
//
// Prices include VAT (D5). Shawarma 23.00 = 20.00 + 3.00 VAT, cost 9.
// Juice 11.50 = 10.00 + 1.50 VAT, cost 4.
//   2026-11-19 (before the period): 1 shawarma, cash.
//   2026-11-20: 105 shawarmas, one per invoice, cash: 2415.00 (VAT 315.00, net 2100.00), cost 945.
//   2026-11-21: 2 juices by card: 23.00 (VAT 3.00, net 20.00), cost 8;
//               1 shawarma + 2 juices, 6.00 off, split 15 cash / 25 card: 40.00
//               (VAT 6.00 × 40/46 = 5.22, net 34.78), cost 17;
//               the return of one 2026-11-20 shawarma (credit note, cash): 23.00, VAT 3.00, cost 9;
//               a purchase on credit: 10 juices at 4.00 + 15% = 40.00 + 6.00 = 46.00, unpaid;
//               a payment voucher of 50.00 (and one of 30.00, voided).
//   2026-11-20: a receipt voucher of 100.00.
// The hours (the dashboard, 2026-12-06), stored in UTC, Riyadh 3 hours ahead:
//   2026-11-20: 99 sales at 09:30 UTC (Riyadh 12), one at 21:30 UTC the day
//               before (Riyadh 00:30), 5 at 20:45 UTC (Riyadh 23);
//   2026-11-21: the two sales at 15:10 UTC (Riyadh 18), the credit note at
//               16:00 UTC (Riyadh 19), which no hour counts.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';

let t: TestApp;
let token: string;
let shawarma: number;
let juice: number;

const api = (method: 'post' | 'get', path: string, body?: Record<string, unknown>) => {
  const req = request(t.app)[method](path).set(bearer(token));
  return body ? req.send(body) : req;
};
/** A setup step that must succeed: the setup stops with what the server said. */
const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const sell = async (items: Array<{ product_id: number; qty: number }>, extra: Record<string, unknown> = {}) =>
  (await must(api('post', '/api/invoices', { items, payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }), 201)).body as {
    invoice: { id: number };
  };
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = async (day: string) => {
  await t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);
  await t.run('UPDATE purchases SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);
};
const summary = (query: string, as = token) => request(t.app).get(`/api/v1/reports/sales-summary${query}`).set(bearer(as));

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  shawarma = (await api('post', '/api/products', { sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', kind: 'dish', sell_price: 23, cost_price: 9, tax_rate: 15 })).body.product.id;
  juice = (await api('post', '/api/products', { sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', sell_price: 11.5, cost_price: 4, tax_rate: 15, stock_qty: 500 })).body.product.id;
  const supplierId = (await api('post', '/api/suppliers', { name_ar: 'مورد العصير' })).body.supplierId;

  await sell([{ product_id: shawarma, qty: 1 }]);
  await dateToday(D0);

  const first = (await sell([{ product_id: shawarma, qty: 1 }])).invoice;
  for (let i = 1; i < 105; i++) await sell([{ product_id: shawarma, qty: 1 }]);
  await dateToday(D1);

  await sell([{ product_id: juice, qty: 2 }], { payment_method: 'card' });
  await sell(
    [
      { product_id: shawarma, qty: 1 },
      { product_id: juice, qty: 2 },
    ],
    { payment_method: 'split', cash_amount: 15, discount_total: 6 }
  );
  await must(api('post', `/api/invoices/${first.id}/credit-note`), 201);
  await must(api('post', '/api/purchases', { supplier_id: supplierId, payment_status: 'credit', items: [{ product_id: juice, qty: 10, unit_cost: 4, tax_rate: 15 }] }), 201);
  await dateToday(D2);

  const voucher = (body: Record<string, unknown>) =>
    api('post', '/api/vouchers', { payment_channel: 'cash', party_name: 'جهة', category: 'عام', notes: '', ...body });
  await must(voucher({ voucher_type: 'receipt', amount: 100, voucher_date: D1 }), 201);
  await must(voucher({ voucher_type: 'payment', amount: 50, voucher_date: D2 }), 201);
  await must(voucher({ voucher_type: 'payment', amount: 30, voucher_date: D2 }), 201);
  const voided = (await t.one('SELECT id FROM vouchers WHERE amount = 30')) as { id: number };
  await must(api('post', `/api/vouchers/${voided.id}/void`, { reason: 'خطأ في المبلغ' }), 200);

  await t.run("UPDATE invoices SET created_at = '2026-11-20 09:30:00.000' WHERE business_date = ? ORDER BY id LIMIT 99", [D1]);
  await t.run("UPDATE invoices SET created_at = '2026-11-20 20:45:00.000' WHERE business_date = ? ORDER BY id DESC LIMIT 5", [D1]);
  await t.run("UPDATE invoices SET created_at = '2026-11-19 21:30:00.000' WHERE business_date = ? AND created_at NOT IN ('2026-11-20 09:30:00.000', '2026-11-20 20:45:00.000')", [D1]);
  await t.run("UPDATE invoices SET created_at = IF(invoice_type_code = '381', '2026-11-21 16:00:00.000', '2026-11-21 15:10:00.000') WHERE business_date = ?", [D2]);
}, 120_000);
afterAll(() => t.cleanup());

describe('the sales summary of a period', () => {
  it('counts every invoice of the period, past the 100 the screens load', async () => {
    const res = await summary(`?from=${D1}&to=${D2}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      from: D1,
      to: D2,
      sales: { count: 107, total: 2478, discount: 6, vat: 323.22, net: 2154.78 },
      returns: { count: 1, total: 23, vat: 3, net: 20 },
      after_returns: { total: 2455, vat: 320.22, net: 2134.78 },
      payments: { cash: 2407, card: 48 },
      profit: { cost: 961, gross_profit: 1173.78 },
      purchases: { count: 1, net: 40, vat: 6, total: 46, unpaid: 46 },
      vouchers: { receipts: 100, payments: 50 },
      vat_due: 314.22,
      top_items: [
        { product_id: shawarma, name_ar: 'شاورما', name_en: 'Shawarma', qty: 105, total: 2415 },
        { product_id: juice, name_ar: 'عصير', name_en: 'Juice', qty: 4, total: 46 },
      ],
      days: [
        { date: D1, invoices: 105, sales: 2415, returns: 0, net: 2415 },
        { date: D2, invoices: 2, sales: 63, returns: 23, net: 40 },
      ],
      hours: [
        { hour: 0, invoices: 1, sales: 23 },
        { hour: 12, invoices: 99, sales: 2277 },
        { hour: 18, invoices: 2, sales: 63 },
        { hour: 23, invoices: 5, sales: 115 },
      ],
    });
  });

  it('counts each sale in the Riyadh hour it was made, and no credit note', async () => {
    const day2 = (await summary(`?from=${D2}&to=${D2}`)).body.data;
    // The credit note of 19:00 counts in no hour.
    expect(day2.hours).toEqual([{ hour: 18, invoices: 2, sales: 63 }]);
    expect((await summary(`?from=${D0}&to=${D0}`)).body.data.hours).toHaveLength(1);
  });

  it('counts a return on the day it was issued, not on the day of the sale', async () => {
    const day1 = (await summary(`?from=${D1}&to=${D1}`)).body.data;
    expect(day1.sales).toMatchObject({ count: 105, total: 2415 });
    expect(day1.returns).toEqual({ count: 0, total: 0, vat: 0, net: 0 });
    const day2 = (await summary(`?from=${D2}&to=${D2}`)).body.data;
    expect(day2.returns).toMatchObject({ count: 1, total: 23 });
    expect(day2.after_returns.total).toBe(40);
  });

  it('takes one day when only one date is sent, and today when none is', async () => {
    expect((await summary(`?from=${D0}`)).body.data).toMatchObject({ from: D0, to: D0, sales: { count: 1, total: 23 } });
    expect((await summary(`?to=${D0}`)).body.data).toMatchObject({ from: D0, to: D0 });
    const today = (await summary('')).body.data;
    expect(today.from).toBe(today.to);
    expect(today.sales.count).toBe(0);
  });

  it('is empty, not an error, for a period without documents', async () => {
    const res = await summary('?from=2025-01-01&to=2025-01-31');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ sales: { count: 0, total: 0 }, top_items: [], days: [], hours: [], vat_due: 0 });
  });
});

describe('what the summary refuses', () => {
  it.each([
    ['?from=2026-13-01', 'from', 'INVALID_DATE'],
    ['?to=yesterday', 'to', 'INVALID_DATE'],
    [`?from=${D2}&to=${D1}`, 'to', 'INVALID_DATE'],
    ['?from=2025-01-01&to=2026-01-02', 'from', 'TOO_LARGE'],
  ])('%s', async (query, field, reason) => {
    const res = await summary(query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details).toMatchObject({ field, reason });
  });

  it('needs reports.view, and a session', async () => {
    const cashier = (await createUserWithRole(t.app, token, 'cashier', 'cashier-summary@test.local')).token;
    expect((await summary('', cashier)).status).toBe(403);
    expect((await request(t.app).get('/api/v1/reports/sales-summary')).status).toBe(401);
  });
});
