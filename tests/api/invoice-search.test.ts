import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Any invoice found from the sales screen (owner, 2026-12-05): GET
// /api/v1/invoices filters every document, not only the latest 100 the
// workspace loads, and says which credit note returned each sale.
//
//   D0: the first sale, cash, to شركة الأفق (VAT 300000000000003)
//   D1: 104 cash sales without a customer
//   D2: a card sale to مؤسسة النخيل, a split sale, and the credit note of the first sale
const D0 = '2026-11-01';
const D1 = '2026-11-02';
const D2 = '2026-11-03';

interface Row {
  id: number;
  uuid: string;
  invoice_number: string;
  invoice_type_code: string;
  payment_method: string;
  customer_name: string;
  customer_vat: string;
  returned_by: string | null;
}

let t: TestApp;
let token: string;
let first: Row;
let card: Row;
let split: Row;
let credit: Row;
let total: number;

const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const list = (query: string, as = token) => request(t.app).get(`/api/v1/invoices${query}`).set(bearer(as));
const rowsOf = async (query: string) => {
  const res = await list(query);
  if (res.status !== 200) throw new Error(`list answered ${res.status}: ${JSON.stringify(res.body)}`);
  return { rows: res.body.data as Row[], total: res.body.meta.total as number };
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
  const customer = async (body: Record<string, unknown>) => ((await must(post('/api/customers', body), 201)).body as { customerId: number }).customerId;
  const horizon = await customer({ name_ar: 'شركة الأفق', vat_number: '300000000000003' });
  const palms = await customer({ name_ar: 'مؤسسة النخيل' });
  const sell = async (extra: Record<string, unknown> = {}) =>
    ((await must(post('/api/invoices', { items: [{ product_id: dish.product.id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }), 201))
      .body as { invoice: Row }).invoice;

  first = await sell({ customer_id: horizon, invoice_subtype: '0100000' });
  await dateToday(D0);
  for (let i = 0; i < 104; i++) await sell();
  await dateToday(D1);
  card = await sell({ payment_method: 'card', customer_id: palms });
  split = await sell({ payment_method: 'split', cash_amount: 10 });
  credit = ((await must(post(`/api/invoices/${first.id}/credit-note`, {}), 201)).body as { invoice: Row }).invoice;
  await dateToday(D2);
  total = ((await t.one('SELECT COUNT(*) AS n FROM invoices')) as { n: number }).n;
}, 120_000);
afterAll(() => t.cleanup());

describe('the invoice list without a filter', () => {
  it('pages every document, newest first, and tells each sale its credit note', async () => {
    expect(total).toBe(108);
    const { rows, total: listed } = await rowsOf('?pageSize=200');
    expect(listed).toBe(108);
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(first.id)?.returned_by).toBe(credit.invoice_number);
    expect(byId.get(credit.id)?.returned_by).toBeNull();
    expect(byId.get(card.id)?.returned_by).toBeNull();
    expect(rows.every((r) => 'returned_by' in r)).toBe(true);
  });
});

describe('the search', () => {
  it('finds a document past the latest 100 the workspace loads, with its return', async () => {
    const boot = await getBootstrap(t.app, token);
    expect((boot.invoices as Row[]).some((i) => i.id === first.id)).toBe(false);
    const { rows, total: found } = await rowsOf(`?q=${encodeURIComponent(first.invoice_number)}`);
    expect(found).toBe(1);
    expect(rows[0]).toMatchObject({ id: first.id, returned_by: credit.invoice_number });
    // The whole number as typed in small letters (found on its index).
    expect((await rowsOf(`?q=${first.invoice_number.toLowerCase()}`)).rows.map((r) => r.id)).toEqual([first.id]);
  });

  it('matches a part of the number, whatever the case', async () => {
    expect((await rowsOf('?q=cn-')).rows.map((r) => r.id)).toEqual([credit.id]);
    const ends = first.invoice_number.slice(-6); // "-00001": the first sale and the first credit note
    expect(credit.invoice_number.endsWith(ends)).toBe(true);
    expect((await rowsOf(`?q=${ends}`)).rows.map((r) => r.id)).toEqual([credit.id, first.id]);
  });

  it("matches a part of the customer's name or VAT number, or of the public link's id", async () => {
    const byName = await rowsOf(`?q=${encodeURIComponent('الأفق')}`);
    expect(byName.rows.map((r) => r.id)).toContain(first.id);
    expect(byName.rows.every((r) => r.customer_name.includes('الأفق'))).toBe(true);
    const byVat = await rowsOf('?q=30000000000000');
    expect(byVat.rows.map((r) => r.id)).toContain(first.id);
    expect(byVat.rows.every((r) => r.customer_vat.includes('30000000000000'))).toBe(true);
    expect((await rowsOf(`?q=${encodeURIComponent('النخيل')}`)).rows.map((r) => r.id)).toEqual([card.id]);
    expect((await rowsOf(`?q=${card.uuid.slice(0, 13).toUpperCase()}`)).rows.map((r) => r.id)).toEqual([card.id]);
  });

  it('takes % and _ as they are, never as wildcards', async () => {
    expect((await rowsOf('?q=%25')).total).toBe(0);
    expect((await rowsOf('?q=_')).total).toBe(0);
    expect((await rowsOf(`?q=${first.invoice_number.replace(/-/g, '_')}`)).total).toBe(0);
  });

  it('ignores an empty search', async () => {
    expect((await rowsOf('?q=')).total).toBe(total);
    expect((await rowsOf('?q=%20%20')).total).toBe(total);
  });
});

describe('the filters', () => {
  it('keep the Riyadh business days asked, both included', async () => {
    expect((await rowsOf(`?from=${D1}&to=${D1}`)).total).toBe(104);
    expect((await rowsOf(`?from=${D2}`)).rows.map((r) => r.id)).toEqual([credit.id, split.id, card.id]);
    expect((await rowsOf(`?to=${D0}`)).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf(`?from=${D0}&to=${D2}`)).total).toBe(total);
  });

  it('keep a kind of document and a payment method', async () => {
    expect((await rowsOf('?type=381')).rows.map((r) => r.id)).toEqual([credit.id]);
    expect((await rowsOf('?type=388')).total).toBe(total - 1);
    expect((await rowsOf('?payment=card')).rows.map((r) => r.id)).toEqual([card.id]);
    expect((await rowsOf('?payment=split')).rows.map((r) => r.id)).toEqual([split.id]);
  });

  it('combine, and page what they keep', async () => {
    const query = `?type=388&payment=cash&from=${D1}&to=${D2}&pageSize=50`;
    const pages = [await rowsOf(`${query}&page=1`), await rowsOf(`${query}&page=2`), await rowsOf(`${query}&page=3`)];
    expect(pages.map((p) => p.total)).toEqual([104, 104, 104]);
    expect(pages.map((p) => p.rows.length)).toEqual([50, 50, 4]);
    const ids = pages.flatMap((p) => p.rows.map((r) => r.id));
    expect(new Set(ids).size).toBe(104);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(pages.flatMap((p) => p.rows).every((r) => r.invoice_type_code === '388' && r.payment_method === 'cash')).toBe(true);
  });

  it('refuse what is not a filter, in the v1 envelope', async () => {
    const cases: Array<[string, string, string]> = [
      ['?from=2026-13-01', 'from', 'INVALID_DATE'],
      [`?from=${D2}&to=${D1}`, 'to', 'INVALID_DATE'],
      ['?type=380', 'type', 'INVALID_CHOICE'],
      ['?payment=cheque', 'payment', 'INVALID_CHOICE'],
      [`?q=${'x'.repeat(61)}`, 'q', 'TOO_LONG'],
    ];
    for (const [query, field, reason] of cases) {
      const res = await list(query);
      expect({ query, status: res.status, code: res.body.error?.code, details: res.body.error?.details }).toEqual({
        query,
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { field, reason },
      });
    }
  });
});

describe('who may search', () => {
  it('anyone who may read invoices, and no one else', async () => {
    const cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier-search@test.local');
    expect((await list('?q=cn-', cashier.token)).status).toBe(200);
    const role = await must(request(t.app).post('/api/roles').set(bearer(token)).send({ name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['inventory.view'] }), 201);
    const roleId = (role.body as { role: { id: number } }).role.id;
    await must(
      request(t.app)
        .post('/api/users')
        .set(bearer(token))
        .send({ full_name: 'kitchen user', email: 'kitchen-search@test.local', phone: '', password: 'user-pass-123', role_id: roleId, is_active: true }),
      201
    );
    const kitchen = (await request(t.app).post('/api/auth/login').send({ email: 'kitchen-search@test.local', password: 'user-pass-123' })).body.token as string;
    const refused = await list('?q=cn-', kitchen);
    expect(refused.status).toBe(403);
  });
});
