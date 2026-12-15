import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The sales screen's figures, analytics and customers computed by the server
// (owner, 2026-12-15, options 3a 4a): every document the ledger's filters keep,
// not the latest 100 the workspace loads. Hand-calculated figures.
//
// Prices include VAT (D5). Shawarma 23.00 = 20.00 + 3.00 VAT, cost 9.
// Juice 11.50 = 10.00 + 1.50 VAT, cost 4.
//   2026-11-19: customer A buys 2 shawarmas, cash: 46.00 (VAT 6.00, net 40.00), cost 18.
//   2026-11-20: 103 juices, one per invoice, cash: 1184.50 (VAT 154.50, net 1030.00), cost 412.
//   2026-11-21: customer B, 1 shawarma + 1 juice by card: 34.50 (VAT 4.50, net 30.00), cost 13;
//               2 juices split 10 cash / 13 card: 23.00 (VAT 3.00, net 20.00), cost 8;
//               the credit note of A's sale (cash, as the sale): 46.00, VAT 6.00, net 40.00, cost 18.
//   Then shawarma's cost price becomes 50: the profit keeps each line's cost when sold.
// Customer C never buys.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';

let t: TestApp;
let token: string;
let shawarma: number;
let juice: number;
let customerA: number;
let customerB: number;

const api = (method: 'post' | 'get', path: string, body?: Record<string, unknown>) => {
  const req = request(t.app)[method](path).set(bearer(token));
  return body ? req.send(body) : req;
};
/** A setup step that must succeed: the setup stops with what the server said. */
const must = async (pending: PromiseLike<request.Response>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const sell = async (items: Array<{ product_id: number; qty: number }>, extra: Record<string, unknown> = {}) =>
  (await must(api('post', '/api/invoices', { items, payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }), 201)).body as {
    invoice: { id: number };
  };
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = (day: string) => t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);
const read = (path: string, as = token) => request(t.app).get(path).set(bearer(as));
const summary = async (query = '', as = token) => {
  const res = await read(`/api/v1/invoices/summary${query}`, as);
  expect(res.status).toBe(200);
  return res.body.data;
};
const analytics = async (query = '', as = token) => {
  const res = await read(`/api/v1/invoices/analytics${query}`, as);
  expect(res.status).toBe(200);
  return res.body.data;
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  shawarma = (await api('post', '/api/products', { sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', kind: 'dish', sell_price: 23, cost_price: 9, tax_rate: 15 })).body.product.id;
  juice = (await api('post', '/api/products', { sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', sell_price: 11.5, cost_price: 4, tax_rate: 15, stock_qty: 500 })).body.product.id;
  customerA = (await must(api('post', '/api/customers', { name_ar: 'شركة الأفق' }), 201)).body.customerId;
  customerB = (await must(api('post', '/api/customers', { name_ar: 'مؤسسة النور' }), 201)).body.customerId;
  await must(api('post', '/api/customers', { name_ar: 'شركة بلا مشتريات' }), 201);

  const first = (await sell([{ product_id: shawarma, qty: 2 }], { customer_id: customerA })).invoice;
  await dateToday(D0);

  for (let i = 0; i < 103; i++) await sell([{ product_id: juice, qty: 1 }]);
  await dateToday(D1);

  await sell(
    [
      { product_id: shawarma, qty: 1 },
      { product_id: juice, qty: 1 },
    ],
    { payment_method: 'card', customer_id: customerB }
  );
  await sell([{ product_id: juice, qty: 2 }], { payment_method: 'split', cash_amount: 10 });
  await must(api('post', `/api/invoices/${first.id}/credit-note`), 201);
  await dateToday(D2);

  await t.run('UPDATE products SET cost_price = 50 WHERE id = ?', [shawarma]);
}, 120_000);
afterAll(() => t.cleanup());

describe('the figures above the ledger', () => {
  it('add up every document, past the 100 the workspace loads, at each line cost when sold', async () => {
    expect((await getBootstrap(t.app, token)).invoices).toHaveLength(100);
    expect(await summary()).toEqual({
      sales_count: 106,
      returns_count: 1,
      net_sales: 1242,
      returns_total: 46,
      net_vat: 162,
      cash_total: 1194.5,
      card_total: 47.5,
      net_revenue: 1080,
      gross_profit: 647,
      profit_margin: 59.9,
    });
  });

  it('follow the period, and never show cash below 0', async () => {
    // The day's credit note gave back 46.00 in cash; the day took 10.00 in cash.
    expect(await summary(`?from=${D2}&to=${D2}`)).toEqual({
      sales_count: 2,
      returns_count: 1,
      net_sales: 11.5,
      returns_total: 46,
      net_vat: 1.5,
      cash_total: 0,
      card_total: 47.5,
      net_revenue: 10,
      gross_profit: 7,
      profit_margin: 70,
    });
    expect(await summary(`?from=${D1}&to=${D1}`)).toMatchObject({ sales_count: 103, returns_count: 0, net_sales: 1184.5, gross_profit: 618 });
  });

  it('follow the payment, the type and the search', async () => {
    expect(await summary('?payment=card')).toEqual({
      sales_count: 1,
      returns_count: 0,
      net_sales: 34.5,
      returns_total: 0,
      net_vat: 4.5,
      cash_total: 0,
      card_total: 34.5,
      net_revenue: 30,
      gross_profit: 17,
      profit_margin: 56.7,
    });
    expect(await summary('?type=381')).toEqual({
      sales_count: 0,
      returns_count: 1,
      net_sales: -46,
      returns_total: 46,
      net_vat: -6,
      cash_total: 0,
      card_total: 0,
      net_revenue: -40,
      gross_profit: -22,
      profit_margin: 0,
    });
    // A's sale and its credit note cancel out.
    expect(await summary(`?q=${encodeURIComponent('الأفق')}`)).toEqual({
      sales_count: 1,
      returns_count: 1,
      net_sales: 0,
      returns_total: 46,
      net_vat: 0,
      cash_total: 0,
      card_total: 0,
      net_revenue: 0,
      gross_profit: 0,
      profit_margin: 0,
    });
  });

  it('are zeros for a period with no document', async () => {
    expect(await summary('?from=2026-01-01&to=2026-01-02')).toEqual({
      sales_count: 0,
      returns_count: 0,
      net_sales: 0,
      returns_total: 0,
      net_vat: 0,
      cash_total: 0,
      card_total: 0,
      net_revenue: 0,
      gross_profit: 0,
      profit_margin: 0,
    });
    expect(await analytics('?from=2026-01-01&to=2026-01-02')).toEqual({ days: [], products: [] });
  });
});

describe('the analytics tab', () => {
  it('gives each business day, newest first, and the products by net revenue', async () => {
    expect(await analytics()).toEqual({
      days: [
        { date: D2, sales_count: 2, returns_count: 1, net_sales: 11.5, net_vat: 1.5 },
        { date: D1, sales_count: 103, returns_count: 0, net_sales: 1184.5, net_vat: 154.5 },
        { date: D0, sales_count: 1, returns_count: 0, net_sales: 46, net_vat: 6 },
      ],
      products: [
        { product_id: juice, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', net_qty: 106, net_revenue: 1060, net_cost: 424, profit: 636, margin: 60 },
        // Three sold, two returned; cost 9 when sold, though it is 50 today.
        { product_id: shawarma, sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', net_qty: 1, net_revenue: 20, net_cost: 9, profit: 11, margin: 55 },
      ],
    });
  });

  it('follows the ledger filters', async () => {
    const day = await analytics(`?from=${D2}&to=${D2}`);
    expect(day.days).toEqual([{ date: D2, sales_count: 2, returns_count: 1, net_sales: 11.5, net_vat: 1.5 }]);
    // The returned shawarmas outweigh the one sold that day.
    expect(day.products.map((p: { sku: string; net_qty: number; net_revenue: number }) => [p.sku, p.net_qty, p.net_revenue])).toEqual([
      ['JUICE', 3, 30],
      ['SHAW', -1, -20],
    ]);
    // B's sale alone: the shawarma (20.00 before VAT) above the juice (10.00).
    expect((await analytics('?payment=card')).products.map((p: { sku: string }) => p.sku)).toEqual(['SHAW', 'JUICE']);
  });
});

describe('the customers tab', () => {
  it('counts every document of each customer that bought, a credit note taken off', async () => {
    const res = await read('/api/v1/invoices/by-customer');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { customer_id: customerA, sales_count: 1, net_total: 0 },
      { customer_id: customerB, sales_count: 1, net_total: 34.5 },
    ]);
  });
});

describe('who may read them', () => {
  it('shows the cashier the figures without the profit or the costs', async () => {
    const cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier-figures@test.local');
    expect(await summary('', cashier.token)).toMatchObject({ sales_count: 106, net_sales: 1242, net_revenue: 1080, gross_profit: null, profit_margin: null });
    const products = (await analytics('', cashier.token)).products as Array<Record<string, unknown>>;
    expect(products[0]).toMatchObject({ sku: 'JUICE', net_qty: 106, net_revenue: 1060, net_cost: null, profit: null, margin: null });
    expect(products.every((p) => p.net_cost === null && p.profit === null && p.margin === null)).toBe(true);
    expect((await read('/api/v1/invoices/by-customer', cashier.token)).status).toBe(200);
  });

  it('refuses whoever may not read invoices, and anyone signed out', async () => {
    const role = await must(api('post', '/api/v1/roles', { name_ar: 'المستودع', permissions: ['inventory.view'] }), 201);
    await must(api('post', '/api/v1/users', { full_name: 'Store', email: 'store@test.local', password: 'store-pass-12', role_id: role.body.data.id }), 201);
    const store = (await request(t.app).post('/api/v1/auth/login').send({ email: 'store@test.local', password: 'store-pass-12' })).body.data.token as string;
    for (const path of ['/api/v1/invoices/summary', '/api/v1/invoices/analytics', '/api/v1/invoices/by-customer']) {
      expect((await read(path, store)).status).toBe(403);
      expect((await request(t.app).get(path)).status).toBe(401);
    }
  });

  it('refuses what is not a filter, as the ledger does', async () => {
    const cases: Array<[string, string, string]> = [
      ['?from=2026-13-01', 'from', 'INVALID_DATE'],
      [`?from=${D2}&to=${D1}`, 'to', 'INVALID_DATE'],
      ['?type=380', 'type', 'INVALID_CHOICE'],
      ['?payment=cheque', 'payment', 'INVALID_CHOICE'],
      [`?q=${'x'.repeat(61)}`, 'q', 'TOO_LONG'],
    ];
    for (const path of ['/api/v1/invoices/summary', '/api/v1/invoices/analytics']) {
      for (const [query, field, reason] of cases) {
        const res = await read(`${path}${query}`);
        expect({ path, query, status: res.status, code: res.body.error?.code, details: res.body.error?.details }).toEqual({
          path,
          query,
          status: 400,
          code: 'VALIDATION_FAILED',
          details: { field, reason },
        });
      }
    }
  });
});
