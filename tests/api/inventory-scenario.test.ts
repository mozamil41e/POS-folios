import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { riyadhDate, riyadhToday } from '../../shared/dates.ts';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The restaurant manager's whole scenario (owner, 2026-12-14, stage D): the
// seven acceptance tests of the spec one after the other on one restaurant,
// then the reports read what they did. Every figure is worked out by hand in
// the comments.
//
// Water and Pepsi are bought by the carton of 36, the meat by the carton
// weighed on receipt; the marinade, the oil and the bread start with an
// opening stock. A skewer takes 120 g of meat, 45 g of marinade, 5 ml of oil
// and 2 breads.

let t: TestApp;
let admin: string;
let supplierId: number;
let skuCount = 0;
const units: Record<string, number> = {};
const unitNames: Record<string, string> = {};
const year = new Date().getUTCFullYear();
const today = riyadhToday();
const tomorrow = riyadhDate(new Date(Date.now() + 86_400_000));
const yesterday = riyadhDate(new Date(Date.now() - 86_400_000));

const product = async (fields: Record<string, unknown>) => {
  skuCount += 1;
  const res = await request(t.app)
    .post('/api/v1/products')
    .set(bearer(admin))
    .send({ sku: `SC-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
  expect(res.status).toBe(201);
  return res.body.data.id as number;
};
const buy = (items: Array<Record<string, unknown>>) =>
  request(t.app)
    .post('/api/v1/purchases')
    .set(bearer(admin))
    .send({ supplier_id: supplierId, payment_status: 'paid', prices_include_vat: false, items: items.map((l) => ({ tax_rate: 15, ...l })) });
const sell = (productId: number, qty: number) =>
  request(t.app)
    .post('/api/invoices')
    .set(bearer(admin))
    .send({ items: [{ product_id: productId, qty }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
const make = (productId: number, qty: number) => request(t.app).post('/api/v1/production-batches').set(bearer(admin)).send({ product_id: productId, qty });
const stockOf = async (id: number) => (await t.one<{ stock_qty: number; cost_price: number }>('SELECT stock_qty, cost_price FROM products WHERE id = ?', [id]))!;
const count = async (table: string) => Number((await t.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n);
const report = async (name: string, query = '') => {
  const res = await request(t.app).get(`/api/v1/reports/${name}${query}`).set(bearer(admin));
  expect(res.status).toBe(200);
  return res.body.data;
};

let water: number;
let pepsi: number;
let meat: number;
let marinade: number;
let oil: number;
let bread: number;
let skewer: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  supplierId = (await request(t.app).post('/api/suppliers').set(bearer(admin)).send({ name_ar: 'مورد المطعم' })).body.supplierId;
  for (const row of await t.all<{ id: number; code: string; name_ar: string }>('SELECT id, code, name_ar FROM units WHERE code IS NOT NULL')) {
    units[row.code] = Number(row.id);
    unitNames[row.code] = row.name_ar;
  }
  water = await product({ name_ar: 'ماء', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36, is_default: true }] });
  pepsi = await product({ name_ar: 'بيبسي', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36 }] });
  meat = await product({ name_ar: 'لحم', kind: 'raw', sell_price: 0, base_unit_id: units.g, purchase_units: [{ unit_id: units.carton, weighed: true }] });
  // Opening stock at their cost per base unit: marinade 10 a kg (0.01 a gram), oil 9 a litre, bread 0.25.
  marinade = await product({ name_ar: 'تتبيلة', kind: 'raw', sell_price: 0, base_unit_id: units.g, cost_price: 0.01, stock_qty: 2000 });
  oil = await product({ name_ar: 'زيت', kind: 'raw', sell_price: 0, base_unit_id: units.ml, cost_price: 0.009, stock_qty: 1000 });
  bread = await product({ name_ar: 'خبز', kind: 'raw', sell_price: 0, base_unit_id: units.piece, cost_price: 0.25, stock_qty: 50 });
  skewer = await product({ name_ar: 'سيخ أقاشي', kind: 'prepared', base_unit_id: units.piece, sell_price: 15 });
});
afterAll(() => t.cleanup());

describe("the manager's seven tests, in order", () => {
  it('1: two cartons of water add 72 pieces at 30 / 36 = 0.833333; selling 2 leaves 70', async () => {
    const res = await buy([{ product_id: water, qty: 2, unit_cost: 30, unit_id: units.carton }]);
    expect(res.status).toBe(201);
    expect(await stockOf(water)).toEqual({ stock_qty: 72, cost_price: 0.833333 });
    expect((await sell(water, 2)).status).toBe(201);
    expect((await stockOf(water)).stock_qty).toBe(70);
  });

  it('2: a carton of Pepsi adds 36 cans at 51 / 36 = 1.416667', async () => {
    expect((await buy([{ product_id: pepsi, qty: 1, unit_cost: 51, unit_id: units.carton }])).status).toBe(201);
    expect(await stockOf(pepsi)).toEqual({ stock_qty: 36, cost_price: 1.416667 });
  });

  it('3: a carton of meat weighed at 7 kg adds 7000 g at 140 / 7000 = 0.02 a gram', async () => {
    const res = await buy([{ product_id: meat, qty: 1, unit_cost: 140, unit_id: units.carton, actual_qty: 7, actual_unit_id: units.kg }]);
    expect(res.status).toBe(201);
    expect(await stockOf(meat)).toEqual({ stock_qty: 7000, cost_price: 0.02 });
  });

  it('4: 20 skewers take 2400 g, 900 g, 100 ml and 40 breads, for 67.9: 3.395 each', async () => {
    const recipe = await request(t.app)
      .put(`/api/v1/products/${skewer}/recipe`)
      .set(bearer(admin))
      .send({
        yield_qty: 1,
        lines: [
          { component_id: meat, qty: 0.12, unit_id: units.kg },
          { component_id: marinade, qty: 45 },
          { component_id: oil, qty: 5, unit_id: units.ml },
          { component_id: bread, qty: 2 },
        ],
      });
    expect(recipe.status).toBe(200);
    const res = await make(skewer, 20);
    expect(res.status).toBe(201);
    // 2400 × 0.02 = 48; 900 × 0.01 = 9; 100 × 0.009 = 0.9; 40 × 0.25 = 10: 67.9 for 20.
    expect(res.body.data).toMatchObject({ batch_number: `PRD-${year}-00001`, qty: 20, unit_cost: 3.395, total_cost: 67.9 });
    expect(await stockOf(skewer)).toEqual({ stock_qty: 20, cost_price: 3.395 });
    expect(await Promise.all([meat, marinade, oil, bread].map(async (id) => (await stockOf(id)).stock_qty))).toEqual([4600, 1100, 900, 10]);
  });

  it('5: selling 3 skewers leaves 17, and no ingredient moves', async () => {
    const movements = await count('stock_movements');
    expect((await sell(skewer, 3)).status).toBe(201);
    expect((await stockOf(skewer)).stock_qty).toBe(17);
    // One movement only: the skewers' sale.
    expect(await count('stock_movements')).toBe(movements + 1);
    expect(await Promise.all([meat, marinade, oil, bread].map(async (id) => (await stockOf(id)).stock_qty))).toEqual([4600, 1100, 900, 10]);
  });

  it('6: 10 more skewers need 20 breads where 10 are left: refused, and nothing is taken', async () => {
    const before = await Promise.all([meat, marinade, oil, bread, skewer].map(stockOf));
    const movements = await count('stock_movements');
    const res = await make(skewer, 10);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRODUCTION_SHORTAGE');
    expect(res.body.error.details.shortages).toEqual([expect.objectContaining({ product_id: bread, needed: 20, available: 10 })]);
    expect(await Promise.all([meat, marinade, oil, bread, skewer].map(stockOf))).toEqual(before);
    expect(await count('stock_movements')).toBe(movements);
    expect(await count('production_batches')).toBe(1);
  });

  it('7: 5 skewers thrown away as leftovers leave 12, at a loss of 5 × 3.395 = 16.975 → 16.98', async () => {
    const res = await request(t.app).post('/api/v1/stock-movements/waste').set(bearer(admin)).send({ product_id: skewer, qty: 5, reason: 'leftover', notes: 'بقي من الأمس' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ type: 'waste', qty_delta: -5, balance_after: 12, reference_no: `WST-${year}-00001` });
    expect(await stockOf(skewer)).toEqual({ stock_qty: 12, cost_price: 3.395 });
  });
});

describe('the reports read what happened', () => {
  it('prepared products: 0 at the start, 20 made, 3 sold, 5 thrown away, 12 at the end', async () => {
    const data = await report('prepared-products');
    expect(data.rows).toEqual([
      {
        product_id: skewer,
        sku: 'SC-7',
        name_ar: 'سيخ أقاشي',
        name_en: 'سيخ أقاشي',
        unit_ar: unitNames.piece,
        unit_en: 'Piece',
        opening: 0,
        produced: 20,
        sold: 3,
        wasted: 5,
        used: 0,
        other: 0,
        closing: 12,
      },
    ]);
    expect(data.totals).toEqual({ products: 1, produced: 1, out_of_stock: 0, wasted: 1 });
    // From tomorrow: the 12 left are the balance at the start and at the end, nothing moved.
    expect((await report('prepared-products', `?from=${tomorrow}`)).rows[0]).toMatchObject({ opening: 12, produced: 0, sold: 0, wasted: 0, closing: 12 });
    // Up to yesterday: nothing yet.
    expect((await report('prepared-products', `?to=${yesterday}`)).rows[0]).toMatchObject({ opening: 0, produced: 0, closing: 0 });
    // Today alone: everything.
    expect((await report('prepared-products', `?from=${today}&to=${today}`)).rows[0]).toMatchObject({ opening: 0, produced: 20, sold: 3, wasted: 5, closing: 12 });
  });

  it('raw consumption: meat 2400 g = 48, bread 40 = 10, marinade 900 g = 9, oil 100 ml = 0.9, the largest cost first', async () => {
    const data = await report('raw-consumption');
    expect(data.rows.map((r: Record<string, unknown>) => [r.product_id, r.kind, r.unit_ar, r.used, r.returned, r.net, r.cost])).toEqual([
      [meat, 'raw', unitNames.g, 2400, 0, 2400, 48],
      [bread, 'raw', unitNames.piece, 40, 0, 40, 10],
      [marinade, 'raw', unitNames.g, 900, 0, 900, 9],
      [oil, 'raw', unitNames.ml, 100, 0, 100, 0.9],
    ]);
    expect(data.totals).toEqual({ products: 4, cost: 67.9 });
  });

  it('daily production: one batch of 20 skewers today, 67.9', async () => {
    const data = await report('daily-production');
    expect(data.rows).toEqual([
      { business_date: today, product_id: skewer, sku: 'SC-7', name_ar: 'سيخ أقاشي', name_en: 'سيخ أقاشي', unit_ar: unitNames.piece, unit_en: 'Piece', batches: 1, qty: 20, total_cost: 67.9 },
    ]);
    expect(data.totals).toEqual({ batches: 1, days: 1, total_cost: 67.9 });
  });

  it("production cost: 3.395 a skewer, as the recipe at today's costs", async () => {
    const data = await report('production-cost');
    expect(data.rows).toEqual([
      expect.objectContaining({
        batch_number: `PRD-${year}-00001`,
        business_date: today,
        product_id: skewer,
        qty: 20,
        unit_cost: 3.395,
        total_cost: 67.9,
        estimate_unit_cost: 3.395,
        difference: 0,
        difference_pct: 0,
      }),
    ]);
    expect(data.totals).toEqual({ batches: 1, total_cost: 67.9, estimate_cost: 67.9, difference: 0 });
  });

  it("purchase items: each line in the supplier's unit beside what entered stock, latest first", async () => {
    const data = await report('purchase-items');
    const line = (r: Record<string, unknown>) => [r.purchase_number, r.product_id, r.unit_qty, r.unit_ar, r.unit_price, r.qty, r.base_unit_ar, r.unit_cost, r.line_subtotal, r.line_vat, r.line_total];
    expect(data.rows.map(line)).toEqual([
      // 1 carton weighed at 7 kg: 140 + VAT 21 = 161.
      [`PO-${year}-00003`, meat, 1, unitNames.carton, 140, 7000, unitNames.g, 0.02, 140, 21, 161],
      // 1 carton at 51: VAT 7.65, 58.65.
      [`PO-${year}-00002`, pepsi, 1, unitNames.carton, 51, 36, unitNames.piece, 1.416667, 51, 7.65, 58.65],
      // 2 cartons at 30: 60 + VAT 9 = 69.
      [`PO-${year}-00001`, water, 2, unitNames.carton, 30, 72, unitNames.piece, 0.833333, 60, 9, 69],
    ]);
    expect(data.rows[0]).toMatchObject({ supplier_name: 'مورد المطعم', business_date: today, sku: 'SC-3', name_ar: 'لحم' });
    expect(data.totals).toEqual({ lines: 3, subtotal: 251, vat: 37.65, total: 288.65 });
    expect(data.row_count).toBe(3);
    // One product's lines.
    const one = await report('purchase-items', `?product_id=${water}`);
    expect(one.rows.map(line)).toEqual([[`PO-${year}-00001`, water, 2, unitNames.carton, 30, 72, unitNames.piece, 0.833333, 60, 9, 69]]);
    expect(one.totals).toEqual({ lines: 1, subtotal: 60, vat: 9, total: 69 });
  });

  it('wastage: the 5 skewers, their reason and their loss', async () => {
    const data = await report('wastage');
    expect(data.rows).toEqual([expect.objectContaining({ product_id: skewer, type: 'waste', reason: 'leftover', qty: 5, unit_cost: 3.395, loss: 16.98 })]);
    expect(data.by_reason).toEqual([{ reason: 'leftover', count: 1, loss: 16.98 }]);
  });

  it("one product's movements: the balance before and after each, its unit, its cost and who made it", async () => {
    const data = await report('stock-movements', `?product_id=${skewer}`);
    const move = (r: Record<string, unknown>) => [r.type, r.qty_delta, r.balance_before, r.balance_after, r.unit_ar, r.unit_cost, r.user_name];
    expect(data.rows.map(move)).toEqual([
      ['waste', -5, 17, 12, unitNames.piece, 3.395, 'Owner Admin'],
      ['sale', -3, 20, 17, unitNames.piece, 3.395, 'Owner Admin'],
      ['production_in', 20, 0, 20, unitNames.piece, 3.395, 'Owner Admin'],
    ]);
    expect(data.totals).toEqual({ count: 3, qty_in: 20, qty_out: 8 });
  });

  it('keeps every product\'s ledger equal to its stock', async () => {
    const rows = await t.all<{ id: number; stock_qty: number; ledger: number }>(
      'SELECT p.id, p.stock_qty, COALESCE(SUM(sm.qty_delta), 0) AS ledger FROM products p LEFT JOIN stock_movements sm ON sm.product_id = p.id GROUP BY p.id, p.stock_qty ORDER BY p.id'
    );
    expect(rows.map((r) => [Number(r.id), Number(r.stock_qty), Number(r.ledger)])).toEqual([
      [water, 70, 70],
      [pepsi, 36, 36],
      [meat, 4600, 4600],
      [marinade, 1100, 1100],
      [oil, 900, 900],
      [bread, 10, 10],
      [skewer, 12, 12],
    ]);
  });
});

describe('a voided batch', () => {
  it('counts nowhere: made then voided is not made, and what it took came back', async () => {
    // 2 skewers: 240 g of meat, 90 g of marinade, 10 ml of oil, 4 breads; then voided.
    const res = await make(skewer, 2);
    expect(res.status).toBe(201);
    const voided = await request(t.app).post(`/api/v1/production-batches/${res.body.data.id}/void`).set(bearer(admin)).send({ reason: 'سُجّلت بالخطأ' });
    expect(voided.status).toBe(200);

    expect((await report('prepared-products')).rows[0]).toMatchObject({ produced: 20, sold: 3, wasted: 5, used: 0, other: 0, closing: 12 });
    // Meat: 2640 taken, 240 back: 2400 net, (2640 − 240) × 0.02 = 48.
    const consumption = await report('raw-consumption');
    expect(consumption.rows[0]).toMatchObject({ product_id: meat, used: 2640, returned: 240, net: 2400, cost: 48 });
    expect(consumption.rows[1]).toMatchObject({ product_id: bread, used: 44, returned: 4, net: 40, cost: 10 });
    expect(consumption.totals).toEqual({ products: 4, cost: 67.9 });
    expect((await report('daily-production')).totals).toEqual({ batches: 1, days: 1, total_cost: 67.9 });
    expect((await report('production-cost')).rows).toHaveLength(1);
  });
});

describe('the cost at which a recipe would make it today', () => {
  it('follows the ingredients: meat bought dearer raises the estimate, the batch keeps its cost', async () => {
    // 3 kg at 75: 0.025 a gram. Average (4600 × 0.02 + 3000 × 0.025) / 7600 = 167 / 7600 = 0.021974.
    expect((await buy([{ product_id: meat, qty: 1, unit_cost: 75, unit_id: units.carton, actual_qty: 3, actual_unit_id: units.kg }])).status).toBe(201);
    expect(await stockOf(meat)).toEqual({ stock_qty: 7600, cost_price: 0.021974 });
    // A skewer now: 120 × 0.021974 = 2.63688, + 0.45 + 0.045 + 0.5 = 3.63188.
    // 3.395 − 3.63188 = −0.23688, −0.23688 / 3.63188 = −6.52 %.
    const data = await report('production-cost');
    expect(data.rows[0]).toMatchObject({ unit_cost: 3.395, total_cost: 67.9, estimate_unit_cost: 3.63188, difference: -0.23688, difference_pct: -6.52 });
    // 20 × 3.63188 = 72.6376 → 72.64; 67.9 − 72.6376 = −4.7376 → −4.74.
    expect(data.totals).toEqual({ batches: 1, total_cost: 67.9, estimate_cost: 72.64, difference: -4.74 });
  });
});

describe('who sees what', () => {
  it('leaves the costs out for a reader who may not see them, and refuses the production cost report', async () => {
    // reports.view lets a user see costs today (D11): the reports are told directly.
    const { productionReports } = await import('../../server/src/modules/reports/production-reports.ts');
    const { movementReports } = await import('../../server/src/modules/reports/movement-reports.ts');
    const consumption = await productionReports['raw-consumption']({}, false);
    expect(consumption.rows[0].cost).toBeNull();
    expect(consumption.totals.cost).toBeNull();
    const daily = await productionReports['daily-production']({}, false);
    expect(daily.rows[0].total_cost).toBeNull();
    expect(daily.totals.total_cost).toBeNull();
    await expect(productionReports['production-cost']({}, false)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const moves = await movementReports['stock-movements']({ productId: skewer }, false);
    expect(moves.rows.every((r) => r.unit_cost === null)).toBe(true);
  });

  it('refuses a user without reports.view', async () => {
    const role = await request(t.app).post('/api/roles').set(bearer(admin)).send({ name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['inventory.view'] });
    expect(role.status).toBe(201);
    const user = await request(t.app)
      .post('/api/users')
      .set(bearer(admin))
      .send({ full_name: 'kitchen user', email: 'kitchen-scenario@test.local', phone: '', password: 'user-pass-123', role_id: role.body.role.id, is_active: true });
    expect(user.status).toBe(201);
    const kitchen = (await request(t.app).post('/api/auth/login').send({ email: 'kitchen-scenario@test.local', password: 'user-pass-123' })).body.token as string;
    for (const name of ['prepared-products', 'purchase-items', 'raw-consumption', 'daily-production', 'production-cost']) {
      expect((await request(t.app).get(`/api/v1/reports/${name}`).set(bearer(kitchen))).status).toBe(403);
    }
  });
});
