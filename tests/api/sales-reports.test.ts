import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The reports screen's sales and returns reports, computed by the server
// (R6.1b, 2026-12-05). Hand-calculated figures over 109 documents: the screens
// load only the latest 100, the reports count them all.
//
// Prices include VAT (D5); cost is each line's cost when sold.
//   Shawarma (dish) 23.00 = 20.00 + 3.00 VAT, cost 9.   Juice 11.50 = 10.00 + 1.50, cost 4, stock 500.
//   Cola 3.45 = 3.00 + 0.45, cost 1, stock 50.          Water 2.30 = 2.00 + 0.30, cost 0.50, stock 100.
//   Chips: cost 3, stock 20, never sold.                 Meat (raw material): cost 18, stock 10, never sold.
//
//   D0 (before the period): 1 shawarma, cash.
//   D1: 103 shawarmas, one per invoice, cash: 2369.00 (net 2060, VAT 309), cost 927;
//       3 colas, cash: 10.35 (net 9, VAT 1.35), cost 3;
//       2 juices by card to شركة الأفق (tax invoice): 23.00 (net 20, VAT 3), cost 8.
//   D2: 1 shawarma + 1 water to مؤسسة النخيل, split 10 cash / 15.30 card: 25.30 (net 22, VAT 3.30), cost 9.50;
//       the credit note of the first D1 shawarma (cash): 23.00 (net 20, VAT 3), cost 9;
//       the credit note of the juice sale (card): 23.00 (net 20, VAT 3), cost 8.
//
// Over D1–D2: 106 sales, 2 returns; after returns net 2071.00, VAT 310.65,
// total 2381.65; cost 947.50 − 17 = 930.50; gross profit 1140.50.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';
const D3 = '2026-11-22';
const PERIOD = `?from=${D1}&to=${D2}`;

let t: TestApp;
let token: string;
const ids: Record<string, number> = {};
let walkIn = '';
let horizonSale: { id: number; invoice_number: string };
let firstShawarma: { id: number; invoice_number: string };
let palmsSale: { id: number; invoice_number: string };
const notes: Array<{ id: number; invoice_number: string }> = [];

const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
type Sold = { id: number; invoice_number: string; customer_name: string };
const sell = async (items: Array<[string, number]>, extra: Record<string, unknown> = {}) =>
  ((
    await must(
      post('/api/invoices', {
        items: items.map(([product, qty]) => ({ product_id: ids[product], qty })),
        payment_method: 'cash',
        invoice_subtype: '0200000',
        discount_total: 0,
        ...extra,
      }),
      201
    )
  ).body as { invoice: Sold }).invoice;
const dateToday = (day: string) => t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?, ?)', [day, D0, D1, D2, D3]);
const report = async (name: string, query = PERIOD, as = token) => {
  const res = await request(t.app).get(`/api/v1/reports/${name}${query}`).set(bearer(as));
  if (res.status !== 200) throw new Error(`${name} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  const product = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/products', { tax_rate: 15, ...body }), 201)).body as { product: { id: number } }).product.id;
  };
  await product('shawarma', { sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', kind: 'dish', sell_price: 23, cost_price: 9 });
  await product('juice', { sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', sell_price: 11.5, cost_price: 4, stock_qty: 500 });
  await product('cola', { sku: 'COLA', name_ar: 'كولا', name_en: 'Cola', sell_price: 3.45, cost_price: 1, stock_qty: 50 });
  await product('water', { sku: 'WATER', name_ar: 'ماء', name_en: 'Water', sell_price: 2.3, cost_price: 0.5, stock_qty: 100 });
  await product('chips', { sku: 'CHIPS', name_ar: 'شيبس', name_en: 'Chips', sell_price: 3.45, cost_price: 3, stock_qty: 20 });
  await product('meat', { sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', sell_price: 0, cost_price: 18, stock_qty: 10 });
  const customer = async (body: Record<string, unknown>) => ((await must(post('/api/customers', body), 201)).body as { customerId: number }).customerId;
  ids.horizon = await customer({ name_ar: 'شركة الأفق', vat_number: '300000000000003', phone: '0500000001' });
  ids.palms = await customer({ name_ar: 'مؤسسة النخيل' });
  ids.idle = await customer({ name_ar: 'عميل بلا مشتريات' });

  await sell([['shawarma', 1]]);
  await dateToday(D0);

  firstShawarma = await sell([['shawarma', 1]]);
  walkIn = (firstShawarma as Sold).customer_name;
  for (let i = 1; i < 103; i++) await sell([['shawarma', 1]]);
  await sell([['cola', 3]]);
  horizonSale = await sell([['juice', 2]], { payment_method: 'card', customer_id: ids.horizon, invoice_subtype: '0100000' });
  await dateToday(D1);

  palmsSale = await sell([['shawarma', 1], ['water', 1]], { payment_method: 'split', cash_amount: 10, customer_id: ids.palms });
  for (const sale of [firstShawarma, horizonSale]) {
    notes.push(((await must(post(`/api/invoices/${sale.id}/credit-note`, {}), 201)).body as { invoice: Sold }).invoice);
  }
  await dateToday(D2);
}, 120_000);
afterAll(() => t.cleanup());

describe('daily sales', () => {
  it('sums each day after returns, newest first, over every invoice of the period', async () => {
    expect(await report('daily-sales')).toEqual({
      days: [
        { date: D2, sales: 1, returns: 2, subtotal: -18, vat: -2.7, total: -20.7 },
        { date: D1, sales: 105, returns: 0, subtotal: 2089, vat: 313.35, total: 2402.35 },
      ],
      totals: { sales: 106, returns: 2, subtotal: 2071, vat: 310.65, total: 2381.65 },
    });
  });

  it('covers every document without a period, and nothing outside the one asked', async () => {
    const all = await report('daily-sales', '');
    expect(all.days.map((d: { date: string }) => d.date)).toEqual([D2, D1, D0]);
    expect(all.totals).toMatchObject({ sales: 107, returns: 2, total: 2404.65 });
    expect(await report('daily-sales', `?from=${D3}`)).toEqual({ days: [], totals: { sales: 0, returns: 0, subtotal: 0, vat: 0, total: 0 } });
  });
});

describe('payment methods', () => {
  it('splits what came in cash and by card, a split sale in both, less the refunds', async () => {
    expect(await report('payment-methods')).toEqual({
      // 103 × 23 + 10.35 + the split's 10 cash; the shawarma returned in cash
      cash: { invoices: 104, received: 2389.35, refunded: 23 },
      // 23 + the split's 15.30 card; the juice returned by card
      card: { invoices: 1, received: 38.3, refunded: 23 },
      split: { invoices: 1, sales_total: 25.3, returns_total: 0 },
    });
  });
});

describe('top selling items', () => {
  it('ranks the products by revenue after returns, with the profit from the cost when sold', async () => {
    const data = await report('top-items');
    expect(data.rows).toEqual([
      { product_id: ids.shawarma, sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', qty: 103, revenue: 2060, profit: 1133 },
      { product_id: ids.cola, sku: 'COLA', name_ar: 'كولا', name_en: 'Cola', qty: 3, revenue: 9, profit: 6 },
      { product_id: ids.water, sku: 'WATER', name_ar: 'ماء', name_en: 'Water', qty: 1, revenue: 2, profit: 1.5 },
      { product_id: ids.juice, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', qty: 0, revenue: 0, profit: 0 },
    ]);
    expect(data.row_count).toBe(4);
    expect(data.totals).toEqual({ qty: 107, revenue: 2071 });
  });

  it('keeps the profit from the cost when sold, after the cost price changes', async () => {
    await must(request(t.app).patch(`/api/v1/products/${ids.shawarma}`).set(bearer(token)).send({ cost_price: 15 }), 200);
    const shawarma = (await report('top-items')).rows.find((r: { product_id: number }) => r.product_id === ids.shawarma);
    expect(shawarma.profit).toBe(1133);
    await must(request(t.app).patch(`/api/v1/products/${ids.shawarma}`).set(bearer(token)).send({ cost_price: 9 }), 200);
  });
});

describe('returns', () => {
  it('lists the credit notes, newest first, with their originals and totals', async () => {
    const data = await report('credit-notes');
    expect(data.rows.map((r: { id: number }) => r.id)).toEqual([notes[1].id, notes[0].id]);
    expect(data.rows[0]).toEqual({
      id: notes[1].id,
      invoice_number: notes[1].invoice_number,
      related_invoice_number: horizonSale.invoice_number,
      created_at: expect.any(String),
      customer_name: 'شركة الأفق',
      vat_total: 3,
      grand_total: 23,
    });
    expect(data.row_count).toBe(2);
    expect(data.totals).toEqual({ count: 2, subtotal: 40, vat: 6, total: 46 });
  });

  it('sums the returned products, the largest refund first', async () => {
    const data = await report('returned-items');
    expect(data.rows).toEqual([
      { product_id: ids.juice, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', qty: 2, total: 23 },
      { product_id: ids.shawarma, sku: 'SHAW', name_ar: 'شاورما', name_en: 'Shawarma', qty: 1, total: 23 },
    ]);
    expect(data.totals).toEqual({ qty: 3, total: 46, credit_notes: 2 });
  });
});

describe('customers', () => {
  it('lists every registered customer with their sales after returns, VAT included', async () => {
    const data = await report('customers');
    expect(data.rows).toEqual([
      // A customer saved without an English name takes the Arabic one.
      { id: ids.horizon, name_ar: 'شركة الأفق', name_en: 'شركة الأفق', vat_number: '300000000000003', phone: '0500000001', invoices: 1, total: 0 },
      { id: ids.palms, name_ar: 'مؤسسة النخيل', name_en: 'مؤسسة النخيل', vat_number: '', phone: '', invoices: 1, total: 25.3 },
      { id: ids.idle, name_ar: 'عميل بلا مشتريات', name_en: 'عميل بلا مشتريات', vat_number: '', phone: '', invoices: 0, total: 0 },
    ]);
    expect(data.totals).toEqual({ customers: 3, registered_total: 25.3, all_total: 2381.65, sales_count: 106 });
  });

  it('gives the profit per customer, walk-in sales together under their name', async () => {
    const data = await report('customer-profit');
    expect(data.rows).toEqual([
      // 103 + 1 sales; net 2060 + 9 − 20 = 2049; cost 927 + 3 − 9 = 921
      { customer_id: null, name: walkIn, invoices: 104, net_sales: 2049, cost: 921, profit: 1128 },
      { customer_id: ids.palms, name: 'مؤسسة النخيل', invoices: 1, net_sales: 22, cost: 9.5, profit: 12.5 },
      { customer_id: ids.horizon, name: 'شركة الأفق', invoices: 1, net_sales: 0, cost: 0, profit: 0 },
    ]);
    expect(data.totals).toEqual({ invoices: 106, net_sales: 2071, cost: 930.5, profit: 1140.5 });
  });
});

describe('gross profit', () => {
  it('gives each document its revenue and cost, a credit note negative, and the period totals', async () => {
    const data = await report('gross-profit');
    expect(data.row_count).toBe(108);
    expect(data.rows).toHaveLength(108);
    expect(data.totals).toEqual({ net_sales: 2071, cost: 930.5, profit: 1140.5 });
    const byId = new Map(data.rows.map((r: { id: number }) => [r.id, r]));
    expect(byId.get(palmsSale.id)).toMatchObject({ invoice_type_code: '388', customer_name: 'مؤسسة النخيل', revenue: 22, cost: 9.5 });
    expect(byId.get(notes[0].id)).toMatchObject({ invoice_type_code: '381', revenue: -20, cost: -9 });
    expect(data.rows.slice(0, 3).map((r: { id: number }) => r.id)).toEqual([notes[1].id, notes[0].id, palmsSale.id]);
  });
});

describe('slow-moving items', () => {
  it('lists what is in stock and sold twice or less, never a dish, the money tied up first', async () => {
    const data = await report('slow-movers');
    expect(data.rows).toEqual([
      { product_id: ids.meat, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', stock_qty: 10, sold: 0, last_sale: null, capital: 180 },
      { product_id: ids.chips, sku: 'CHIPS', name_ar: 'شيبس', name_en: 'Chips', stock_qty: 20, sold: 0, last_sale: null, capital: 60 },
      { product_id: ids.water, sku: 'WATER', name_ar: 'ماء', name_en: 'Water', stock_qty: 99, sold: 1, last_sale: D2, capital: 49.5 },
      // A return does not count against what sold, nor restock (D5).
      { product_id: ids.juice, sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', stock_qty: 498, sold: 2, last_sale: D1, capital: 1992 },
    ]);
    // The cola sold 3 (47 left at 1.00): not slow, but in the stock value.
    expect(data.totals).toEqual({ zero_sale: 2, capital: 2281.5, stock_value: 2328.5 });
  });
});

describe('who sees what', () => {
  it('hides cost and profit when the reader may not see costs', async () => {
    // reports.view itself lets a user see costs today (D11), so every reader
    // of these routes does; the reports still leave the cost out when told to.
    const { salesReports } = await import('../../server/src/modules/reports/sales-reports.ts');
    const period = { from: D1, to: D2 };
    expect((await salesReports['top-items'](period, false)).rows[0]).toMatchObject({ revenue: 2060, profit: null });
    expect((await salesReports['customer-profit'](period, false)).totals).toEqual({ invoices: 106, net_sales: 2071, cost: null, profit: null });
    const gross = await salesReports['gross-profit'](period, false);
    expect(gross.totals).toEqual({ net_sales: 2071, cost: null, profit: null });
    expect(gross.rows[0].cost).toBeNull();
    expect((await salesReports['slow-movers'](period, false)).totals).toEqual({ zero_sale: 2, capital: null, stock_value: null });
  });

  it('refuses a user without reports.view, and a period that is not one', async () => {
    const role = await must(post('/api/roles', { name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['inventory.view'] }), 201);
    await must(
      post('/api/users', { full_name: 'kitchen user', email: 'kitchen-reports@test.local', phone: '', password: 'user-pass-123', role_id: (role.body as { role: { id: number } }).role.id, is_active: true }),
      201
    );
    const kitchen = (await request(t.app).post('/api/auth/login').send({ email: 'kitchen-reports@test.local', password: 'user-pass-123' })).body.token as string;
    expect((await request(t.app).get('/api/v1/reports/daily-sales').set(bearer(kitchen))).status).toBe(403);
    const bad = await request(t.app).get(`/api/v1/reports/daily-sales?from=${D2}&to=${D1}`).set(bearer(token));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'to', reason: 'INVALID_DATE' } });
    expect((await request(t.app).get('/api/v1/reports/daily-sales?from=2026-02-30').set(bearer(token))).body.error.details).toEqual({ field: 'from', reason: 'INVALID_DATE' });
  });
});

describe('a period with more rows than a report sends', () => {
  it('sends the first 5,000 and says how many there are; the totals count them all', async () => {
    // 5,001 copies of the D0 sale (without lines) on D3.
    const digit = '(SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
    const columns =
      'invoice_type_code, invoice_subtype, payment_method, cash_amount, card_amount, customer_name, subtotal, discount_total, vat_total, grand_total, created_at, created_by, seller_name_ar, seller_name_en, seller_vat_number, seller_cr_number, seller_street_ar, seller_building_no, seller_city_ar, seller_postal_code, seller_country_code';
    await t.run(
      `INSERT INTO invoices (uuid, invoice_number, business_date, ${columns})
       SELECT UUID(), CONCAT('BULK-', s.n), ?, ${columns}
       FROM invoices
       CROSS JOIN (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 AS n FROM ${digit} a CROSS JOIN ${digit} b CROSS JOIN ${digit} c CROSS JOIN ${digit} e) s
       WHERE invoices.business_date = ? AND s.n < 5001`,
      [D3, D0]
    );
    const data = await report('gross-profit', `?from=${D3}&to=${D3}`);
    expect(data.row_count).toBe(5001);
    expect(data.rows).toHaveLength(5000);
    expect(data.totals).toEqual({ net_sales: 100_020, cost: 0, profit: 100_020 });
  });
});
