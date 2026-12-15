import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The purchases screen finds any invoice and adds up what its filters keep
// (owner, 2026-12-15, options 1a 2a): GET /api/v1/purchases pages and filters
// every purchase, not only the latest 100 the workspace loads, and
// /api/v1/purchases/summary and /by-supplier compute the screen's figures.
//
// Suppliers, oldest first: مزرعة اللحوم, مورد المشروبات, مورد بلا مشتريات.
//   D0: 2 meat from مزرعة اللحوم at 10.00: 23.00 (20.00 + 3.00) on credit, supplier invoice F-777.
//   D1: 104 purchases from مورد المشروبات, 1 juice at 4.00 each: 4.60 (4.00 + 0.60), paid.
//   D2: 10 meat at 18.00: 207.00 (180.00 + 27.00), 100.00 paid (partial, 107.00 owed);
//       5 meat at 18.00: 103.50 on credit, then voided.
//
// 107 purchases, 106 of them active: total 23.00 + 478.40 + 207.00 = 708.40,
// VAT 3.00 + 62.40 + 27.00 = 92.40, still owed 23.00 + 107.00 = 130.00.
const D0 = '2026-10-01';
const D1 = '2026-10-02';
const D2 = '2026-10-03';

interface Row {
  id: number;
  purchase_number: string;
  supplier_id: number;
  supplier_name: string;
  payment_status: string;
  status: string;
  grand_total: number;
  items: unknown[];
}

let t: TestApp;
let token: string;
const ids: Record<string, number> = {};
let first: Row;
let partial: Row;
let voided: Row;

const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const get = (path: string, as = token) => request(t.app).get(path).set(bearer(as));
const rowsOf = async (query: string) => {
  const res = await get(`/api/v1/purchases${query}`);
  if (res.status !== 200) throw new Error(`list answered ${res.status}: ${JSON.stringify(res.body)}`);
  return { rows: res.body.data as Row[], total: res.body.meta.total as number };
};
const summaryOf = async (query = '') => {
  const res = await get(`/api/v1/purchases/summary${query}`);
  if (res.status !== 200) throw new Error(`summary answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = (day: string) => t.run('UPDATE purchases SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
  const product = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/products', { tax_rate: 15, ...body }), 201)).body as { product: { id: number } }).product.id;
  };
  await product('juice', { sku: 'JUICE', name_ar: 'عصير', sell_price: 11.5, cost_price: 4 });
  await product('meat', { sku: 'MEAT', name_ar: 'لحم', kind: 'raw', sell_price: 0, cost_price: 18 });
  const supplier = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/suppliers', body), 201)).body as { supplierId: number }).supplierId;
  };
  await supplier('meatSupplier', { name_ar: 'مزرعة اللحوم' });
  await supplier('drinksSupplier', { name_ar: 'مورد المشروبات' });
  await supplier('idleSupplier', { name_ar: 'مورد بلا مشتريات' });
  const buy = async (supplierKey: string, productKey: string, qty: number, unitCost: number, extra: Record<string, unknown> = { payment_status: 'paid' }) =>
    ((
      await must(
        post('/api/purchases', { supplier_id: ids[supplierKey], supplier_invoice_no: '', notes: '', items: [{ product_id: ids[productKey], qty, unit_cost: unitCost, tax_rate: 15 }], ...extra }),
        201
      )
    ).body as { purchase: Row }).purchase;

  first = await buy('meatSupplier', 'meat', 2, 10, { payment_status: 'credit', supplier_invoice_no: 'F-777' });
  await dateToday(D0);
  for (let i = 0; i < 104; i++) await buy('drinksSupplier', 'juice', 1, 4);
  await dateToday(D1);
  partial = await buy('meatSupplier', 'meat', 10, 18, { payment_status: 'partial', paid_amount: 100 });
  voided = await buy('meatSupplier', 'meat', 5, 18, { payment_status: 'credit' });
  await must(post(`/api/purchases/${voided.id}/void`, { reason: 'فاتورة مكررة' }), 200);
  await dateToday(D2);
}, 120_000);
afterAll(() => t.cleanup());

describe('the purchase list', () => {
  it('pages every purchase, newest first, telling the whole count', async () => {
    const pages = [await rowsOf('?pageSize=50&page=1'), await rowsOf('?pageSize=50&page=2'), await rowsOf('?pageSize=50&page=3')];
    expect(pages.map((p) => p.total)).toEqual([107, 107, 107]);
    expect(pages.map((p) => p.rows.length)).toEqual([50, 50, 7]);
    const listed = pages.flatMap((p) => p.rows.map((r) => r.id));
    expect(new Set(listed).size).toBe(107);
    expect(listed).toEqual([...listed].sort((a, b) => b - a));
    expect(pages[0].rows[0]).toMatchObject({ id: voided.id, status: 'void' });
    expect(pages[0].rows[0].items).toHaveLength(1);
    const after = await rowsOf('?pageSize=50&page=4');
    expect(after).toEqual({ rows: [], total: 107 });
  });

  it('finds an invoice past the latest 100 the workspace loads', async () => {
    const boot = await getBootstrap(t.app, token);
    expect((boot.purchases as Row[]).some((p) => p.id === first.id)).toBe(false);
    expect((await rowsOf(`?q=${first.purchase_number}`)).rows.map((r) => r.id)).toEqual([first.id]);
    // The number in small letters, the supplier's invoice number in any case, a part of the supplier's name.
    expect((await rowsOf(`?q=${first.purchase_number.toLowerCase()}`)).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf('?q=f-777')).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf(`?q=${encodeURIComponent('اللحوم')}`)).rows.map((r) => r.id)).toEqual([voided.id, partial.id, first.id]);
    expect((await rowsOf('?q=po-')).total).toBe(107);
  });

  it('takes % and _ as they are, and ignores an empty search', async () => {
    expect((await rowsOf('?q=%25')).total).toBe(0);
    expect((await rowsOf('?q=_')).total).toBe(0);
    expect((await rowsOf(`?q=${first.purchase_number.replace(/-/g, '_')}`)).total).toBe(0);
    expect((await rowsOf('?q=%20%20')).total).toBe(107);
  });

  it('keeps a payment status of active invoices, or the void ones', async () => {
    expect((await rowsOf('?status=credit')).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf('?status=partial')).rows.map((r) => r.id)).toEqual([partial.id]);
    expect((await rowsOf('?status=paid&pageSize=200')).total).toBe(104);
    expect((await rowsOf('?status=void')).rows.map((r) => r.id)).toEqual([voided.id]);
  });

  it('keeps the business days asked, both included, and combines the filters', async () => {
    expect((await rowsOf(`?from=${D2}`)).rows.map((r) => r.id)).toEqual([voided.id, partial.id]);
    expect((await rowsOf(`?to=${D0}`)).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf(`?from=${D1}&to=${D1}&pageSize=200`)).total).toBe(104);
    expect((await rowsOf(`?from=${D0}&to=${D2}&status=credit&q=${encodeURIComponent('مزرعة')}`)).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await rowsOf(`?from=${D1}&q=${encodeURIComponent('مزرعة')}`)).rows.map((r) => r.id)).toEqual([voided.id, partial.id]);
  });
});

describe("the screen's figures", () => {
  it('add up every active invoice, a void one nowhere', async () => {
    expect(await summaryOf()).toEqual({ invoices: 106, total: 708.4, vat: 92.4, due: 130 });
  });

  it('add up what the same filters keep', async () => {
    expect(await summaryOf(`?from=${D2}`)).toEqual({ invoices: 1, total: 207, vat: 27, due: 107 });
    expect(await summaryOf(`?q=${encodeURIComponent('اللحوم')}`)).toEqual({ invoices: 2, total: 230, vat: 30, due: 130 });
    expect(await summaryOf('?status=paid')).toEqual({ invoices: 104, total: 478.4, vat: 62.4, due: 0 });
    expect(await summaryOf('?status=void')).toEqual({ invoices: 0, total: 0, vat: 0, due: 0 });
    expect(await summaryOf('?q=nothing-like-this')).toEqual({ invoices: 0, total: 0, vat: 0, due: 0 });
  });

  it("give each supplier's invoices, all of them, leaving out a supplier with none", async () => {
    const res = await get('/api/v1/purchases/by-supplier');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { supplier_id: ids.meatSupplier, invoices: 2, total: 230, due: 130 },
      { supplier_id: ids.drinksSupplier, invoices: 104, total: 478.4, due: 0 },
    ]);
  });
});

describe('what is refused', () => {
  it('a filter that is not one, in the v1 envelope, on the list and the figures', async () => {
    const cases: Array<[string, string, string]> = [
      ['?from=2026-13-01', 'from', 'INVALID_DATE'],
      [`?from=${D2}&to=${D1}`, 'to', 'INVALID_DATE'],
      ['?status=draft', 'status', 'INVALID_CHOICE'],
      [`?q=${'x'.repeat(61)}`, 'q', 'TOO_LONG'],
    ];
    for (const path of ['/api/v1/purchases', '/api/v1/purchases/summary']) {
      for (const [query, field, reason] of cases) {
        const res = await get(`${path}${query}`);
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

  it('anyone who may not read purchases', async () => {
    const cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier-purchases@test.local');
    const accountant = await createUserWithRole(t.app, token, 'accountant', 'accountant-purchases@test.local');
    for (const path of ['/api/v1/purchases', '/api/v1/purchases/summary', '/api/v1/purchases/by-supplier']) {
      expect({ path, status: (await get(path, cashier.token)).status }).toEqual({ path, status: 403 });
      expect({ path, status: (await get(path, accountant.token)).status }).toEqual({ path, status: 200 });
    }
  });
});
