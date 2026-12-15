import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The ledger's CSV file (R6.4, owner 2026-12-06): GET /api/v1/invoices/export
// gives every document the ledger's filters keep, oldest first, headers only,
// up to 50,000 (owner's option a), and how many they keep in all. Reports only:
// the cashier reads the ledger but takes no file of it (owner, 2026-12-06).
//
//   D0: a cash sale to a customer whose name is a spreadsheet formula
//   D1: a card sale with a discount of 3, a split sale (10 cash)
//   D2: the credit note of the first sale
const D0 = '2026-11-01';
const D1 = '2026-11-02';
const D2 = '2026-11-03';
const FORMULA_NAME = '=HYPERLINK("http://evil.example","اضغط")';

interface Row {
  id: number;
  invoice_number: string;
  invoice_type_code: string;
  created_at: string;
  customer_name: string;
  payment_method: string;
  cash_amount: number;
  card_amount: number;
  discount_total: number;
  grand_total: number;
  related_invoice_number: string | null;
  cashier_name: string | null;
}
interface Answer {
  rows: Row[];
  row_count: number;
  limit: number;
}

let t: TestApp;
let token: string;
let first: Row;
let card: Row;
let split: Row;
let credit: Row;

const must = async <T extends { status: number; body: unknown }>(pending: PromiseLike<T>, status: number): Promise<T> => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const exported = (query = '', as = token) => request(t.app).get(`/api/v1/invoices/export${query}`).set(bearer(as));
const fileOf = async (query = ''): Promise<Answer> => {
  const res = await exported(query);
  if (res.status !== 200) throw new Error(`export answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data as Answer;
};
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = (day: string) => t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
  const dish = (await must(post('/api/products', { sku: 'SHAW', name_ar: 'شاورما', kind: 'dish', sell_price: 23, tax_rate: 15 }), 201)).body as {
    product: { id: number };
  };
  const customer = ((await must(post('/api/customers', { name_ar: FORMULA_NAME }), 201)).body as { customerId: number }).customerId;
  const sell = async (extra: Record<string, unknown> = {}) =>
    ((await must(post('/api/invoices', { items: [{ product_id: dish.product.id, qty: 2 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }), 201))
      .body as { invoice: Row }).invoice;

  first = await sell({ customer_id: customer });
  await dateToday(D0);
  card = await sell({ payment_method: 'card', discount_total: 3 });
  split = await sell({ payment_method: 'split', cash_amount: 10 });
  await dateToday(D1);
  credit = ((await must(post(`/api/invoices/${first.id}/credit-note`, {}), 201)).body as { invoice: Row }).invoice;
  await dateToday(D2);
}, 120_000);
afterAll(() => t.cleanup());

describe('the ledger export', () => {
  it('gives every document, oldest first, its header only, and how many there are', async () => {
    const file = await fileOf();
    expect({ row_count: file.row_count, limit: file.limit }).toEqual({ row_count: 4, limit: 50_000 });
    expect(file.rows.map((r) => r.invoice_number)).toEqual([first, card, split, credit].map((r) => r.invoice_number));
    // No lines, no costs, no public id, no seller copy: what the file shows and nothing else.
    expect(Object.keys(file.rows[0]).sort()).toEqual(
      [
        'card_amount',
        'cash_amount',
        'cashier_name',
        'created_at',
        'customer_name',
        'customer_vat',
        'discount_total',
        'grand_total',
        'id',
        'invoice_number',
        'invoice_type_code',
        'order_type',
        'payment_method',
        'related_invoice_number',
        'subtotal',
        'vat_total',
      ].sort()
    );
  });

  it('carries the amounts paid in each way, the discount, the original of a credit note and the cashier', async () => {
    const byNumber = new Map((await fileOf()).rows.map((r) => [r.invoice_number, r]));
    expect(byNumber.get(card.invoice_number)).toMatchObject({ payment_method: 'card', cash_amount: 0, card_amount: 43, discount_total: 3, grand_total: 43 });
    expect(byNumber.get(split.invoice_number)).toMatchObject({ payment_method: 'split', cash_amount: 10, card_amount: 36, grand_total: 46 });
    expect(byNumber.get(credit.invoice_number)).toMatchObject({ invoice_type_code: '381', related_invoice_number: first.invoice_number, grand_total: 46 });
    // The name exactly as typed: the file made from it neutralises it (shared/csv.ts).
    expect(byNumber.get(first.invoice_number)).toMatchObject({ customer_name: FORMULA_NAME, related_invoice_number: null, cashier_name: 'Owner Admin' });
    expect(byNumber.get(first.invoice_number)?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("keeps what the ledger's filters keep", async () => {
    const numbers = async (query: string) => (await fileOf(query)).rows.map((r) => r.invoice_number);
    expect(await numbers(`?from=${D1}&to=${D2}`)).toEqual([card.invoice_number, split.invoice_number, credit.invoice_number]);
    expect(await numbers('?type=381')).toEqual([credit.invoice_number]);
    expect(await numbers('?payment=split')).toEqual([split.invoice_number]);
    // The credit note copies the customer of the sale it returns.
    expect(await numbers(`?q=${encodeURIComponent('HYPERLINK')}`)).toEqual([first.invoice_number, credit.invoice_number]);
    expect((await fileOf(`?from=${D0}&to=${D0}&type=381`)).row_count).toBe(0);
  });

  it('goes by business day with dates, then by number', async () => {
    // A later document on an earlier day comes first when the file is of days.
    await t.run('UPDATE invoices SET business_date = ? WHERE id = ?', [D0, credit.id]);
    try {
      const numbers = (await fileOf(`?from=${D0}&to=${D2}`)).rows.map((r) => r.invoice_number);
      expect(numbers).toEqual([first, credit, card, split].map((r) => r.invoice_number));
    } finally {
      await t.run('UPDATE invoices SET business_date = ? WHERE id = ?', [D2, credit.id]);
    }
  });

  it('refuses what is not a filter, in the v1 envelope', async () => {
    const res = await exported('?type=380');
    expect({ status: res.status, code: res.body.error?.code, details: res.body.error?.details }).toEqual({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: { field: 'type', reason: 'INVALID_CHOICE' },
    });
  });
});

describe('who may export', () => {
  it('those with the reports permission; not the cashier, who reads the ledger only', async () => {
    const cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier-export@test.local');
    expect((await request(t.app).get('/api/v1/invoices').set(bearer(cashier.token))).status).toBe(200);
    expect((await exported('', cashier.token)).status).toBe(403);
    const accountant = await createUserWithRole(t.app, token, 'accountant', 'accountant-export@test.local');
    expect((await exported('', accountant.token)).status).toBe(200);
    expect((await request(t.app).get('/api/v1/invoices/export')).status).toBe(401);
  });
});

describe('a file past the limit', () => {
  it('holds the oldest 50,000 and says how many the filters keep', async () => {
    // 50,001 more sales, written straight to the table (a test database only).
    const digits = '(SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
    await t.run(
      `INSERT INTO invoices (uuid, invoice_number, invoice_type_code, invoice_subtype, payment_method, cash_amount, card_amount, customer_name, subtotal, discount_total, vat_total, grand_total, created_at, business_date, seller_name_ar, seller_name_en, seller_vat_number, seller_cr_number, seller_street_ar, seller_building_no, seller_city_ar, seller_postal_code, seller_country_code)
       SELECT UUID(), CONCAT('INV-2026-', LPAD(n + 100, 6, '0')), '388', '0200000', 'cash', 46, 0, 'عميل نقدي', 40, 0, 6, 46, '2026-11-04 09:00:00.000', '2026-11-04', 'مطعم', 'Restaurant', '', '', '', '', '', '', 'SA'
       FROM (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 + f.d * 10000 AS n FROM ${digits} a, ${digits} b, ${digits} c, ${digits} e, ${digits} f) numbers
       WHERE n < 50001`
    );
    const file = await fileOf();
    expect({ rows: file.rows.length, row_count: file.row_count, limit: file.limit }).toEqual({ rows: 50_000, row_count: 50_005, limit: 50_000 });
    // The oldest first: the four documents above, then the bulk; the newest is left out.
    expect(file.rows.slice(0, 4).map((r) => r.invoice_number)).toEqual([first, card, split, credit].map((r) => r.invoice_number));
    const newest = ((await t.one('SELECT MAX(id) AS id FROM invoices')) as { id: number }).id;
    const ids = file.rows.map((r) => r.id);
    expect(ids.every((id, i) => i === 0 || id > ids[i - 1])).toBe(true);
    expect(ids.includes(newest)).toBe(false);
  }, 120_000);
});
