import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The inventory and production reports (owner, 2026-12-14, stage D;
// decisions D1 D2 D3 all (a)) on what the manager's scenario
// (tests/api/inventory-scenario.test.ts) does not do: a prepared product used
// in another one, a batch voided the next day, an adjustment of a prepared
// product, purchase lines from before migration 012, a voided purchase, and
// periods. Every figure is worked out by hand in the comments.
//
// Dough is made of 200 g of flour (0.002 a gram: 0.4 a piece); a pastry
// batch makes 2 from 1 dough and 20 g of sugar (0.004 a gram): 0.48, 0.24 each.

const D0 = '2026-03-09';
const D1 = '2026-03-10';
const D2 = '2026-03-11';

let t: TestApp;
let admin: string;
let supplierId: number;
let skuCount = 0;
const units: Record<string, number> = {};
const batch: Record<string, number> = {};

let flour: number;
let sugar: number;
let dough: number;
let pastry: number;
let retired: number;
let unused: number;

const product = async (fields: Record<string, unknown>) => {
  skuCount += 1;
  const res = await request(t.app)
    .post('/api/v1/products')
    .set(bearer(admin))
    .send({ sku: `RP-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
  if (res.status !== 201) throw new Error(`a product answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data.id as number;
};
const call = async (pending: PromiseLike<{ status: number; body: { data?: { id?: number } } }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`a setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};
const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(admin)).send(body);
const make = async (productId: number, qty: number) => (await call(post('/api/v1/production-batches', { product_id: productId, qty }), 201))?.id as number;
const buy = async (productId: number, qty: number, unitCost: number) =>
  (await call(post('/api/v1/purchases', { supplier_id: supplierId, payment_status: 'paid', items: [{ product_id: productId, qty, unit_cost: unitCost, tax_rate: 15 }] }), 201))?.id as number;
/** What was done since the last call (all of it today) moves to a day: the movements to 09:00 UTC (12:00 in Riyadh), the documents to that business day. */
const dateNew = async (day: string) => {
  await t.run("UPDATE stock_movements SET created_at = ? WHERE created_at > '2026-06-01'", [`${day} 09:00:00.000`]);
  await t.run("UPDATE production_batches SET business_date = ?, created_at = ? WHERE created_at > '2026-06-01'", [day, `${day} 09:00:00.000`]);
  await t.run("UPDATE purchases SET business_date = ?, created_at = ?, received_at = ? WHERE created_at > '2026-06-01'", [day, `${day} 09:00:00.000`, `${day} 09:00:00.000`]);
};
const report = async (name: string, query = '') => {
  const res = await request(t.app).get(`/api/v1/reports/${name}${query}`).set(bearer(admin));
  if (res.status !== 200) throw new Error(`${name} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};
const rowOf = <T extends { product_id: number }>(rows: T[], id: number) => rows.find((r) => r.product_id === id);

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  supplierId = (await request(t.app).post('/api/suppliers').set(bearer(admin)).send({ name_ar: 'مورد المخبز' })).body.supplierId;
  for (const row of await t.all<{ id: number; code: string }>('SELECT id, code FROM units WHERE code IS NOT NULL')) units[row.code] = Number(row.id);

  flour = await product({ name_ar: 'دقيق', kind: 'raw', sell_price: 0, base_unit_id: units.g, cost_price: 0.002, stock_qty: 10000 });
  sugar = await product({ name_ar: 'سكر', kind: 'raw', sell_price: 0, base_unit_id: units.g, cost_price: 0.004, stock_qty: 5000 });
  dough = await product({ name_ar: 'عجينة', kind: 'prepared', base_unit_id: units.piece });
  pastry = await product({ name_ar: 'معجنات', kind: 'prepared', base_unit_id: units.piece, sell_price: 3 });
  // Taken out of use: one still holding the 5 it opened with (decision B3), one that never moved.
  retired = await product({ name_ar: 'كعك قديم', kind: 'prepared', base_unit_id: units.piece, stock_qty: 5, cost_price: 1 });
  unused = await product({ name_ar: 'محضّر لم يُستخدم', kind: 'prepared', base_unit_id: units.piece });
  await call(post(`/api/v1/products/${retired}/deactivate`, {}), 200);
  await call(post(`/api/v1/products/${unused}/deactivate`, {}), 200);
  await call(request(t.app).put(`/api/v1/products/${dough}/recipe`).set(bearer(admin)).send({ yield_qty: 1, lines: [{ component_id: flour, qty: 200 }] }), 200);
  await call(
    request(t.app)
      .put(`/api/v1/products/${pastry}/recipe`)
      .set(bearer(admin))
      .send({ yield_qty: 2, lines: [{ component_id: dough, qty: 1 }, { component_id: sugar, qty: 20 }] }),
    200
  );

  // D0: flour bought at 0.002 (the cost stays 0.002), and a purchase voided.
  batch.po1 = await buy(flour, 2000, 0.002);
  const voided = await buy(sugar, 1000, 0.004);
  await call(post(`/api/v1/purchases/${voided}/void`, { reason: 'سُجّلت بالخطأ' }), 200);
  await dateNew(D0);

  // D1: dough 4 (800 g), dough 1 (200 g), pastry 2 (1 dough, 20 g of sugar), dough 1 (200 g; voided on D2).
  batch.b1 = await make(dough, 4);
  batch.b2 = await make(dough, 1);
  batch.b3 = await make(pastry, 2);
  batch.b4 = await make(dough, 1);
  await dateNew(D1);

  // D2: the last dough batch voided, a pastry sold, a dough thrown away, one dough found at the count.
  await call(post(`/api/v1/production-batches/${batch.b4}/void`, { reason: 'سُجّلت بالخطأ' }), 200);
  await call(post('/api/invoices', { items: [{ product_id: pastry, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 }), 201);
  await call(post('/api/v1/stock-movements/waste', { product_id: dough, qty: 1, reason: 'spoiled' }), 201);
  await call(post('/api/v1/stock-movements', { product_id: dough, type: 'adjustment', qty: 1, notes: 'جرد' }), 201);
  await dateNew(D2);
}, 120_000);
afterAll(() => t.cleanup());

describe('the prepared products (decision D2a)', () => {
  it('on D1: dough made 6 and used 1 in the pastry, 5 left; 2 pastries made', async () => {
    const data = await report('prepared-products', `?from=${D1}&to=${D1}`);
    expect(rowOf(data.rows, dough)).toMatchObject({ opening: 0, produced: 6, sold: 0, wasted: 0, used: 1, other: 0, closing: 5 });
    expect(rowOf(data.rows, pastry)).toMatchObject({ opening: 0, produced: 2, sold: 0, used: 0, closing: 2 });
  });

  it('on D2: the void takes back what it made, the waste and the count adjustment move the rest', async () => {
    const data = await report('prepared-products', `?from=${D2}&to=${D2}`);
    // 5 − 1 (voided) − 1 (thrown away) + 1 (found) = 4.
    expect(rowOf(data.rows, dough)).toMatchObject({ opening: 5, produced: -1, sold: 0, wasted: 1, used: 0, other: 1, closing: 4 });
    expect(rowOf(data.rows, pastry)).toMatchObject({ opening: 2, produced: 0, sold: 1, closing: 1 });
  });

  it('over every period: opening + made − sold − wasted − used + other = what is left, for every row', async () => {
    const data = await report('prepared-products');
    expect(rowOf(data.rows, dough)).toMatchObject({ opening: 0, produced: 5, sold: 0, wasted: 1, used: 1, other: 1, closing: 4 });
    for (const r of data.rows) expect(r.opening + r.produced - r.sold - r.wasted - r.used + r.other).toBe(r.closing);
    // A product out of use is listed while it holds stock (its opening stock is an adjustment), not when it never moved.
    expect(rowOf(data.rows, retired)).toMatchObject({ other: 5, closing: 5 });
    expect(rowOf(data.rows, unused)).toBeUndefined();
    expect(data.rows.map((r: { product_id: number }) => r.product_id)).toEqual([dough, pastry, retired]);
    expect(data.totals).toEqual({ products: 3, produced: 2, out_of_stock: 0, wasted: 1 });
    // The ledger says the same.
    expect(Number((await t.one<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [dough]))?.stock_qty)).toBe(4);
  });
});

describe('the raw materials used', () => {
  it('on D1: flour 1200 g = 2.4, dough 1 = 0.4 (a prepared product used in another), sugar 20 g = 0.08', async () => {
    const data = await report('raw-consumption', `?from=${D1}&to=${D1}`);
    expect(data.rows.map((r: Record<string, unknown>) => [r.product_id, r.kind, r.used, r.returned, r.net, r.cost])).toEqual([
      [flour, 'raw', 1200, 0, 1200, 2.4],
      [dough, 'prepared', 1, 0, 1, 0.4],
      [sugar, 'raw', 20, 0, 20, 0.08],
    ]);
    expect(data.totals).toEqual({ products: 3, cost: 2.88 });
  });

  it('on D2: the void gave 200 g of flour back, a negative use; the product it made is no ingredient', async () => {
    const data = await report('raw-consumption', `?from=${D2}&to=${D2}`);
    expect(data.rows).toEqual([expect.objectContaining({ product_id: flour, used: 0, returned: 200, net: -200, cost: -0.4 })]);
    expect(data.totals).toEqual({ products: 1, cost: -0.4 });
  });

  it('over both days: what was used net', async () => {
    const data = await report('raw-consumption', `?from=${D1}&to=${D2}`);
    expect(rowOf(data.rows, flour)).toMatchObject({ used: 1200, returned: 200, net: 1000, cost: 2 });
    expect(data.totals).toEqual({ products: 3, cost: 2.48 });
  });
});

describe('the daily production', () => {
  it('adds up the batches of a day per product, leaves the voided one out, and keeps to the business days asked', async () => {
    const data = await report('daily-production', `?from=${D0}&to=${D2}`);
    expect(data.rows.map((r: Record<string, unknown>) => [r.business_date, r.product_id, r.batches, r.qty, r.total_cost])).toEqual([
      [D1, dough, 2, 5, 2],
      [D1, pastry, 1, 2, 0.48],
    ]);
    expect(data.totals).toEqual({ batches: 3, days: 1, total_cost: 2.48 });
    expect((await report('daily-production', `?from=${D2}&to=${D2}`)).rows).toEqual([]);
  });
});

describe('the production cost (decision D3a)', () => {
  it("compares each batch with its recipe at today's costs, the latest first", async () => {
    const data = await report('production-cost');
    expect(data.rows.map((r: Record<string, unknown>) => [r.id, r.qty, r.unit_cost, r.estimate_unit_cost, r.difference, r.difference_pct])).toEqual([
      [batch.b3, 2, 0.24, 0.24, 0, 0],
      [batch.b2, 1, 0.4, 0.4, 0, 0],
      [batch.b1, 4, 0.4, 0.4, 0, 0],
    ]);
  });

  it('follows a cost that changed since, and has no estimate for a product without a recipe now', async () => {
    // Flour at 0.003 today: dough 0.6, so 0.4 is 0.2 below it, −33.33 %. The pastry has no recipe any more.
    await t.run('UPDATE products SET cost_price = 0.003 WHERE id = ?', [flour]);
    await t.run('DELETE l FROM recipe_lines l INNER JOIN recipes r ON r.id = l.recipe_id WHERE r.product_id = ?', [pastry]);
    await t.run('DELETE FROM recipes WHERE product_id = ?', [pastry]);
    const data = await report('production-cost');
    expect(data.rows.map((r: Record<string, unknown>) => [r.id, r.estimate_unit_cost, r.difference, r.difference_pct])).toEqual([
      [batch.b3, null, null, null],
      [batch.b2, 0.6, -0.2, -33.33],
      [batch.b1, 0.6, -0.2, -33.33],
    ]);
    // Total 2.48; the estimate counts the dough only: 5 × 0.6 = 3, against 2 → −1.
    expect(data.totals).toEqual({ batches: 3, total_cost: 2.48, estimate_cost: 3, difference: -1 });
  });
});

describe('the purchase items (decision D1a)', () => {
  it('leaves a voided purchase out, and keeps to the business days asked', async () => {
    const data = await report('purchase-items', `?from=${D0}&to=${D0}`);
    expect(data.rows.map((r: Record<string, unknown>) => [r.purchase_id, r.product_id, r.unit_qty, r.qty])).toEqual([[batch.po1, flour, 2000, 2000]]);
    // 2000 × 0.002 = 4.00 + VAT 0.60.
    expect(data.totals).toEqual({ lines: 1, subtotal: 4, vat: 0.6, total: 4.6 });
    expect((await report('purchase-items', `?from=${D1}&to=${D2}`)).rows).toEqual([]);
  });

  it('shows a line from before migration 012, which kept no unit of its own, in the base unit', async () => {
    await t.run("UPDATE purchase_items SET unit_id = NULL, unit_qty = NULL, unit_factor = NULL, unit_price = NULL, unit_ar = '', unit_en = '' WHERE purchase_id = ?", [batch.po1]);
    const [line] = (await report('purchase-items', `?product_id=${flour}`)).rows;
    expect(line).toMatchObject({ unit_qty: 2000, unit_ar: 'جم', unit_en: 'g', unit_price: 0.002, qty: 2000, base_unit_ar: 'جم', unit_cost: 0.002 });
    expect((await report('purchase-items', `?product_id=${sugar}`)).rows).toEqual([]);
  });
});
