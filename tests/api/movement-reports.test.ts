import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The reports screen's stock movement reports, computed by the server (R6.1d,
// 2026-12-05). Hand-calculated over 91 movements: the screens load only the
// latest 80. A movement counts on its Riyadh day (UTC+3).
//
//   D0: opening stock, juice +500 (cost 4) and meat +100 (cost 18), both "purchase" movements.
//   D1 (12:00 Riyadh): 85 sales of one juice (−1 each); meat written off −3 (تالف).
//   D1 22:30 UTC = D2 01:30 Riyadh: meat written off −2 (منتهي).
//   D2 (12:00 Riyadh): juice bought +20; juice counted up +5 (an adjustment that adds).
//
// Over D1–D2: 89 movements, 25 in, 90 out. Write-offs: −3 and −2 meat, 5 × 18 = 90.00.
// Stock afterwards: juice 500 − 85 + 25 = 440 (× 4 = 1,760), meat 95 (× 18 = 1,710): 3,470.00.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';
const D3 = '2026-11-22';
const PERIOD = `?from=${D1}&to=${D2}`;

let t: TestApp;
let token: string;
const ids: Record<string, number> = {};

const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const move = (product: string, type: string, qty: number, notes: string) =>
  must(post('/api/inventory/movement', { product_id: ids[product], type, qty, notes, reference_no: '' }), 200);
/** The movements made since the last call (all of them today) move to `utc`. */
const dateNew = (utc: string) => t.run("UPDATE stock_movements SET created_at = ? WHERE created_at > '2026-12-01'", [utc]);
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
  await product('juice', { sku: 'JUICE', name_ar: 'عصير', name_en: 'Juice', sell_price: 11.5, cost_price: 4, stock_qty: 500 });
  await product('meat', { sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', kind: 'raw', sell_price: 0, cost_price: 18, stock_qty: 100 });
  await dateNew(`${D0} 09:00:00.000`);

  for (let i = 0; i < 85; i++) {
    await must(post('/api/invoices', { items: [{ product_id: ids.juice, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 }), 201);
  }
  await move('meat', 'adjustment', -3, 'تالف');
  await dateNew(`${D1} 09:00:00.000`);
  await move('meat', 'adjustment', -2, 'منتهي');
  await dateNew(`${D1} 22:30:00.000`);
  await move('juice', 'purchase', 20, 'توريد');
  await move('juice', 'adjustment', 5, 'جرد');
  await dateNew(`${D2} 09:00:00.000`);
}, 120_000);
afterAll(() => t.cleanup());

describe("an item's operations", () => {
  it('lists every movement of the period, the latest first, with what came in and went out', async () => {
    const data = await report('stock-movements');
    expect(data.row_count).toBe(89);
    expect(data.rows).toHaveLength(89);
    expect(data.totals).toEqual({ count: 89, qty_in: 25, qty_out: 90 });
    expect(data.rows.slice(0, 3).map((r: { name_ar: string; type: string; qty_delta: number; notes: string }) => [r.name_ar, r.type, r.qty_delta, r.notes])).toEqual([
      ['عصير', 'adjustment', 5, 'جرد'],
      ['عصير', 'purchase', 20, 'توريد'],
      ['لحم', 'adjustment', -2, 'منتهي'],
    ]);
    expect(data.rows[0]).toEqual({
      id: expect.any(Number),
      created_at: expect.any(String),
      product_id: ids.juice,
      sku: 'JUICE',
      name_ar: 'عصير',
      name_en: 'Juice',
      // The unit, the balance before, the cost kept and the user (stage D, 2026-12-14).
      unit_ar: 'حبة',
      unit_en: 'Piece',
      type: 'adjustment',
      qty_delta: 5,
      balance_before: 435,
      balance_after: 440,
      unit_cost: 4,
      user_name: 'Owner Admin',
      reference_no: expect.any(String),
      notes: 'جرد',
    });
    const sale = data.rows.find((r: { type: string }) => r.type === 'sale');
    expect(sale).toMatchObject({ qty_delta: -1, reference_no: expect.stringMatching(/^INV-/) });
  });

  it('shows no cost for a movement that kept none (before migration 012), and no user for one that has none', async () => {
    const latest = (await report('stock-movements')).rows[0] as { id: number };
    await t.run('UPDATE stock_movements SET unit_cost = NULL, created_by = NULL WHERE id = ?', [latest.id]);
    try {
      expect((await report('stock-movements')).rows[0]).toMatchObject({ id: latest.id, balance_before: 435, unit_cost: null, user_name: '' });
    } finally {
      await t.run('UPDATE stock_movements SET unit_cost = 4, created_by = (SELECT MIN(id) FROM users) WHERE id = ?', [latest.id]);
    }
  });

  it("keeps one product's movements when asked", async () => {
    expect((await report('stock-movements', `${PERIOD}&product_id=${ids.juice}`)).totals).toEqual({ count: 87, qty_in: 25, qty_out: 85 });
    expect((await report('stock-movements', `${PERIOD}&product_id=${ids.meat}`)).totals).toEqual({ count: 2, qty_in: 0, qty_out: 5 });
  });

  it('counts a movement on its Riyadh day, and every movement without a period', async () => {
    // 22:30 UTC on D1 is already D2 in Riyadh.
    expect((await report('stock-movements', `?from=${D1}&to=${D1}`)).totals).toEqual({ count: 86, qty_in: 0, qty_out: 88 });
    expect((await report('stock-movements', `?from=${D2}&to=${D2}`)).totals).toEqual({ count: 3, qty_in: 25, qty_out: 2 });
    expect((await report('stock-movements', '')).totals).toEqual({ count: 91, qty_in: 625, qty_out: 90 });
  });

  it('refuses a product that is not a number', async () => {
    const res = await request(t.app).get('/api/v1/reports/stock-movements?product_id=abc').set(bearer(token));
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual({ field: 'product_id', reason: 'INVALID_NUMBER' });
  });
});

describe('the write-offs', () => {
  it('lists the adjustments that took stock out, valued at the cost they kept, with no reason (decision C3a)', async () => {
    const data = await report('wastage');
    expect(data.rows).toEqual([
      { id: expect.any(Number), created_at: expect.any(String), product_id: ids.meat, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', type: 'adjustment', reason: null, qty: 2, unit_cost: 18, loss: 36, reference_no: expect.any(String), notes: 'منتهي' },
      { id: expect.any(Number), created_at: expect.any(String), product_id: ids.meat, sku: 'MEAT', name_ar: 'لحم', name_en: 'Meat', type: 'adjustment', reason: null, qty: 3, unit_cost: 18, loss: 54, reference_no: expect.any(String), notes: 'تالف' },
    ]);
    expect(data.row_count).toBe(2);
    expect(data.totals).toEqual({ qty: 5, loss: 90, stock_value: 3470 });
    expect(data.by_reason).toEqual([{ reason: null, count: 2, loss: 90 }]);
    expect((await report('wastage', `?from=${D1}&to=${D1}`)).totals).toMatchObject({ qty: 3, loss: 54 });
  });

  it('leaves the cost out when the reader may not see costs', async () => {
    const { movementReports } = await import('../../server/src/modules/reports/movement-reports.ts');
    const data = await movementReports.wastage({ from: D1, to: D2 }, false);
    expect(data.rows[0]).toMatchObject({ qty: 2, unit_cost: null, loss: null });
    expect(data.totals).toEqual({ qty: 5, loss: null, stock_value: null });
    expect(data.by_reason).toEqual([{ reason: null, count: 2, loss: null }]);
  });
});

describe('a period with more movements than a report sends', () => {
  it('sends the first 5,000 and says how many there are; the totals count them all', async () => {
    // 5,001 copies of one D1 sale movement on D3.
    const digit = '(SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
    const sale = (await t.one("SELECT id FROM stock_movements WHERE type = 'sale' ORDER BY id LIMIT 1")) as { id: number };
    await t.run(
      `INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, notes, created_at, created_by)
       SELECT product_id, type, qty_delta, balance_after, reference_no, notes, ?, created_by
       FROM stock_movements
       CROSS JOIN (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 AS n FROM ${digit} a CROSS JOIN ${digit} b CROSS JOIN ${digit} c CROSS JOIN ${digit} e) s
       WHERE stock_movements.id = ? AND s.n < 5001`,
      [`${D3} 09:00:00.000`, sale.id]
    );
    const data = await report('stock-movements', `?from=${D3}&to=${D3}`);
    expect(data.row_count).toBe(5001);
    expect(data.rows).toHaveLength(5000);
    expect(data.totals).toEqual({ count: 5001, qty_in: 0, qty_out: 5001 });
  });
});
