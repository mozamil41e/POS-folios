import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// Waste (owner, 2026-12-14, the restaurant manager's spec, stage C, acceptance
// test 7; decisions 5a, C1a, C2a, C3a). Stock thrown away leaves with its
// reason and its cost that day, numbered WST-, never more than the balance.
// Every figure is worked out by hand in the comments.

let t: TestApp;
let admin: string;
let skuCount = 0;
const units: Record<string, number> = {};
const year = new Date().getUTCFullYear();

const product = async (fields: Record<string, unknown>) => {
  skuCount += 1;
  const res = await request(t.app)
    .post('/api/v1/products')
    .set(bearer(admin))
    .send({ sku: `WS-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
  expect(res.status).toBe(201);
  return res.body.data.id as number;
};
const waste = (body: Record<string, unknown>, token = admin) => request(t.app).post('/api/v1/stock-movements/waste').set(bearer(token)).send(body);
const stockOf = async (id: number) => (await t.one<{ stock_qty: number; cost_price: number }>('SELECT stock_qty, cost_price FROM products WHERE id = ?', [id]))!;
const sell = (productId: number, qty: number) =>
  request(t.app)
    .post('/api/invoices')
    .set(bearer(admin))
    .send({ items: [{ product_id: productId, qty }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
const refusal = (res: { status: number; body: { error: { code: string; details?: Record<string, unknown> } } }) => [
  res.status,
  res.body.error.code,
  res.body.error.details?.field,
  res.body.error.details?.reason,
];
const report = async (name: string) => {
  const res = await request(t.app).get(`/api/v1/reports/${name}`).set(bearer(admin));
  expect(res.status).toBe(200);
  return res.body.data;
};

// The manager's skewers (stage B): 120 g of meat, 45 g of marinade, 5 ml of oil and 2 breads each.
let meat: number;
let marinade: number;
let oil: number;
let bread: number;
let skewer: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  for (const row of await t.all<{ id: number; code: string }>('SELECT id, code FROM units WHERE code IS NOT NULL')) units[row.code] = Number(row.id);
  meat = await product({ name_ar: 'لحم', base_unit_id: units.g, cost_price: 0.02, stock_qty: 5000 });
  marinade = await product({ name_ar: 'تتبيلة', base_unit_id: units.g, cost_price: 0.01, stock_qty: 2000 });
  oil = await product({ name_ar: 'زيت', base_unit_id: units.ml, cost_price: 0.009, stock_qty: 1000 });
  bread = await product({ name_ar: 'خبز', base_unit_id: units.piece, cost_price: 0.25, stock_qty: 100 });
  skewer = await product({ name_ar: 'سيخ أقاشي', kind: 'prepared', base_unit_id: units.piece, sell_price: 15 });
  const recipe = await request(t.app)
    .put(`/api/v1/products/${skewer}/recipe`)
    .set(bearer(admin))
    .send({
      yield_qty: 1,
      lines: [
        { component_id: meat, qty: 120 },
        { component_id: marinade, qty: 45 },
        { component_id: oil, qty: 5 },
        { component_id: bread, qty: 2 },
      ],
    });
  if (recipe.status !== 200) throw new Error(`the recipe answered ${recipe.status}: ${JSON.stringify(recipe.body)}`);
});
afterAll(() => t.cleanup());

describe("the manager's test 7", () => {
  it('throws 5 of the 17 skewers left away: 12 stay, at a loss of 5 × 3.395 = 16.98, with its reason; nothing else moves', async () => {
    // Test 4: 20 skewers cost 67.9 (3.395 each); test 5: 3 sold, 17 left.
    expect((await request(t.app).post('/api/v1/production-batches').set(bearer(admin)).send({ product_id: skewer, qty: 20 })).status).toBe(201);
    expect((await sell(skewer, 3)).status).toBe(201);
    expect(await stockOf(skewer)).toEqual({ stock_qty: 17, cost_price: 3.395 });
    const ingredients = await Promise.all([meat, marinade, oil, bread].map(stockOf));

    const res = await waste({ product_id: skewer, qty: 5, reason: 'leftover', notes: 'بقي من الأمس' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      product_id: skewer,
      type: 'waste',
      qty_delta: -5,
      balance_after: 12,
      reference_no: `WST-${year}-00001`,
      notes: 'بقي من الأمس',
      waste_reason: 'leftover',
    });
    // The cost is not sent to the screens (a movement's cost is for reports that check the permission).
    expect(res.body.data).not.toHaveProperty('unit_cost');

    // Waste does not move the moving average; the ingredients are untouched.
    expect(await stockOf(skewer)).toEqual({ stock_qty: 12, cost_price: 3.395 });
    expect(await Promise.all([meat, marinade, oil, bread].map(stockOf))).toEqual(ingredients);
    expect(await t.one('SELECT unit_cost, waste_reason FROM stock_movements WHERE id = ?', [res.body.data.id])).toEqual({ unit_cost: 3.395, waste_reason: 'leftover' });

    const audit = await t.one<{ entity_id: number; entity_ref: string; details: unknown }>(
      "SELECT entity_id, entity_ref, details FROM audit_logs WHERE action = 'stock_movement.waste'"
    );
    expect(audit?.entity_id).toBe(res.body.data.id);
    expect(audit?.entity_ref).toContain(`WST-${year}-00001`);
    const details = typeof audit?.details === 'string' ? JSON.parse(audit.details) : audit?.details;
    expect(details).toEqual({
      product_id: skewer,
      qty: 5,
      reason: 'leftover',
      notes: 'بقي من الأمس',
      balance_before: 17,
      balance_after: 12,
      unit_cost: 3.395,
      loss: 16.98,
    });

    const wastage = await report('wastage');
    expect(wastage.rows[0]).toMatchObject({ product_id: skewer, type: 'waste', reason: 'leftover', qty: 5, unit_cost: 3.395, loss: 16.98 });
    expect(wastage.by_reason).toEqual([{ reason: 'leftover', count: 1, loss: 16.98 }]);
  });
});

describe('the reason (decision 5a)', () => {
  it('takes one of the five reasons, and "other" only with a note', async () => {
    const before = await stockOf(bread);
    expect(refusal(await waste({ product_id: bread, qty: 1 }))).toEqual([400, 'VALIDATION_FAILED', 'reason', 'REQUIRED']);
    expect(refusal(await waste({ product_id: bread, qty: 1, reason: 'stolen' }))).toEqual([400, 'VALIDATION_FAILED', 'reason', 'INVALID_CHOICE']);
    expect(refusal(await waste({ product_id: bread, qty: 1, reason: 'other' }))).toEqual([400, 'VALIDATION_FAILED', 'notes', 'REQUIRED']);
    expect(refusal(await waste({ product_id: bread, qty: 1, reason: 'other', notes: '   ' }))).toEqual([400, 'VALIDATION_FAILED', 'notes', 'REQUIRED']);
    expect(await stockOf(bread)).toEqual(before);

    const res = await waste({ product_id: bread, qty: 1, reason: 'other', notes: 'سقط على الأرض' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ waste_reason: 'other', notes: 'سقط على الأرض', balance_after: before.stock_qty - 1 });
  });
});

describe('the quantity', () => {
  it('is above 0, whole for pieces, up to 3 decimals for a weight, and never more than the balance', async () => {
    expect(refusal(await waste({ product_id: bread, qty: 0, reason: 'spoiled' }))).toEqual([400, 'VALIDATION_FAILED', 'qty', 'MUST_BE_POSITIVE']);
    expect(refusal(await waste({ product_id: bread, qty: -2, reason: 'spoiled' }))).toEqual([400, 'VALIDATION_FAILED', 'qty', 'MUST_BE_POSITIVE']);
    expect(refusal(await waste({ product_id: meat, qty: 1.2345, reason: 'spoiled' }))).toEqual([400, 'VALIDATION_FAILED', 'qty', 'TOO_MANY_DECIMALS']);
    expect(refusal(await waste({ product_id: bread, qty: 1.5, reason: 'spoiled' }))).toEqual([400, 'VALIDATION_FAILED', 'qty', 'NOT_INTEGER']);

    // 5000 − 20 × 120 = 2600 g of meat; 2.5 g thrown away leaves 2597.5.
    const grams = await waste({ product_id: meat, qty: 2.5, reason: 'spoiled' });
    expect(grams.status).toBe(201);
    expect(grams.body.data.balance_after).toBe(2597.5);

    const { stock_qty: breads } = await stockOf(bread);
    const tooMuch = await waste({ product_id: bread, qty: breads + 1, reason: 'spoiled' });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { field: 'qty', product_id: bread, available: breads, needed: breads + 1 } });
    expect((await stockOf(bread)).stock_qty).toBe(breads);

    // A refusal takes no number: the numbers stay one after the other.
    const refs = await t.all<{ reference_no: string }>("SELECT reference_no FROM stock_movements WHERE type = 'waste' ORDER BY id");
    expect(refs.map((r) => r.reference_no)).toEqual(refs.map((_, i) => `WST-${year}-${String(i + 1).padStart(5, '0')}`));
  });
});

describe('what cannot be thrown away', () => {
  it('refuses a dish, a disabled product and one that does not exist', async () => {
    const dish = await product({ name_ar: 'طبق كبسة', kind: 'dish', base_unit_id: units.piece });
    expect(refusal(await waste({ product_id: dish, qty: 1, reason: 'spoiled' }))).toEqual([400, 'PRODUCT_NOT_STOCKED', 'product_id', undefined]);

    const old = await product({ name_ar: 'صنف قديم', base_unit_id: units.piece, cost_price: 1, stock_qty: 5 });
    expect((await request(t.app).post(`/api/v1/products/${old}/deactivate`).set(bearer(admin))).status).toBe(200);
    expect((await waste({ product_id: old, qty: 1, reason: 'expired' })).status).toBe(404);
    expect((await waste({ product_id: 999999, qty: 1, reason: 'expired' })).body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(refusal(await waste({ qty: 1, reason: 'expired' }))).toEqual([400, 'VALIDATION_FAILED', 'product_id', 'REQUIRED']);
  });
});

describe('the loss stays what it was that day', () => {
  it("keeps the cost of the day the waste was recorded, whatever the product's cost becomes", async () => {
    // 1000 − 20 × 5 = 900 ml of oil at 0.009: 100 ml thrown away cost 0.90.
    const res = await waste({ product_id: oil, qty: 100, reason: 'expired' });
    expect(res.status).toBe(201);
    expect(await stockOf(oil)).toEqual({ stock_qty: 800, cost_price: 0.009 });

    expect((await request(t.app).patch(`/api/v1/products/${oil}`).set(bearer(admin)).send({ cost_price: 0.02 })).status).toBe(200);
    const row = (await report('wastage')).rows.find((r: { id: number }) => r.id === res.body.data.id);
    expect(row).toMatchObject({ type: 'waste', reason: 'expired', qty: 100, unit_cost: 0.009, loss: 0.9 });
  });
});

describe('who may record waste (decision C2a)', () => {
  it('needs inventory.adjust: the cashier is refused', async () => {
    const cashier = await createUserWithRole(t.app, admin, 'cashier', 'cashier@waste.local');
    const before = await stockOf(bread);
    expect((await waste({ product_id: bread, qty: 1, reason: 'spoiled' }, cashier.token)).status).toBe(403);
    expect((await request(t.app).post('/api/inventory/waste').set(bearer(cashier.token)).send({ product_id: bread, qty: 1, reason: 'spoiled' })).status).toBe(403);
    expect(await stockOf(bread)).toEqual(before);
  });
});

describe('at the same moment', () => {
  it('never throws away more than the balance, against another waste or a sale', async () => {
    const water = await product({ name_ar: 'ماء', base_unit_id: units.piece, cost_price: 1, stock_qty: 10 });
    const both = await Promise.all([waste({ product_id: water, qty: 6, reason: 'broken' }), waste({ product_id: water, qty: 6, reason: 'broken' })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await stockOf(water)).stock_qty).toBe(4);

    const [wasted, sold] = await Promise.all([waste({ product_id: water, qty: 3, reason: 'broken' }), sell(water, 3)]);
    expect([wasted.status, sold.status].filter((s) => s === 201)).toHaveLength(1);
    expect((await stockOf(water)).stock_qty).toBe(1);
  });
});

describe('the screen', () => {
  it('records waste and answers the products and the movements', async () => {
    const res = await request(t.app).post('/api/inventory/waste').set(bearer(admin)).send({ product_id: marinade, qty: 50, reason: 'spoiled', notes: 'رائحة' });
    expect(res.status).toBe(200);
    expect(res.body.products.find((p: { id: number }) => p.id === marinade).stock_qty).toBe(2000 - 20 * 45 - 50);
    expect(res.body.movements[0]).toMatchObject({ product_id: marinade, type: 'waste', waste_reason: 'spoiled', qty_delta: -50, notes: 'رائحة' });
  });
});

describe('the reports', () => {
  it('list waste beside the shortage adjustments, the loss per reason in order, and production and waste by their own types', async () => {
    // A count that found 1 bread short (decision C3a: it stays in the report, with no reason).
    expect((await request(t.app).post('/api/v1/stock-movements').set(bearer(admin)).send({ product_id: bread, type: 'adjustment', qty: -1, notes: 'جرد' })).status).toBe(201);
    const wastage = await report('wastage');
    expect(wastage.by_reason.map((r: { reason: string | null }) => r.reason)).toEqual(['expired', 'spoiled', 'leftover', 'broken', 'other', null]);
    expect(wastage.by_reason.find((r: { reason: string | null }) => r.reason === null)).toEqual({ reason: null, count: 1, loss: 0.25 });
    expect(wastage.rows[0]).toMatchObject({ type: 'adjustment', reason: null, qty: 1, unit_cost: 0.25, loss: 0.25, notes: 'جرد' });
    // Every row counts once in the totals.
    expect(wastage.by_reason.reduce((n: number, r: { count: number }) => n + r.count, 0)).toBe(wastage.row_count);

    const types = new Set((await report('stock-movements')).rows.map((r: { type: string }) => r.type));
    expect([...types].sort()).toEqual(['adjustment', 'production_in', 'production_out', 'purchase', 'sale', 'waste']);
  });

  it('keep the ledger equal to the stock', async () => {
    const rows = await t.all<{ id: number; stock_qty: number; moved: number }>(
      `SELECT p.id, p.stock_qty, COALESCE(SUM(sm.qty_delta), 0) AS moved
       FROM products p LEFT JOIN stock_movements sm ON sm.product_id = p.id
       WHERE p.kind <> 'dish' GROUP BY p.id, p.stock_qty`
    );
    for (const row of rows) expect(Number(row.moved)).toBeCloseTo(Number(row.stock_qty), 3);
  });
});

const server = testServer();

// The owner's condition with the approval: no migration changes a quantity or a
// movement already recorded. 015 widens the movement types and adds an empty
// column; what was there stays exactly as it was.
describe.skipIf(!server)('migration 015 on a database that already has products and movements', () => {
  it('keeps every movement as it was, then takes waste with a reason, and only waste', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const throughB = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name <= '014-production'));
      await migrateToLatest(db.kysely, { migrations: throughB });
      await sql`INSERT INTO products (id, sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, base_unit_id, cost_price, sell_price, stock_qty, kind, created_at, updated_at)
                VALUES (1, 'OLD-1', 'صنف', 'Item', 'عام', 'General', 'حبة', 'Pcs', (SELECT id FROM units WHERE code = 'piece'), 1.5, 2, 10, 'stocked', NOW(3), NOW(3))`.execute(db.kysely);
      for (const type of ['purchase', 'sale', 'adjustment', 'return', 'purchase_void', 'production_out', 'production_in', 'production_void']) {
        await sql`INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at)
                  VALUES (1, ${type}, 1, 10, 'OLD', NOW(3))`.execute(db.kysely);
      }
      const read = async () => (await sql`SELECT id, product_id, type, qty_delta, balance_after, unit_cost FROM stock_movements ORDER BY id`.execute(db.kysely)).rows;
      const kept = await read();

      expect(await migrateToLatest(db.kysely)).toEqual(['015-waste', '016-order-type', '017-shifts', '018-shift-midnight-close']);
      expect(await read()).toEqual(kept);
      const reasons = (await sql<{ n: number }>`SELECT COUNT(*) AS n FROM stock_movements WHERE waste_reason IS NOT NULL`.execute(db.kysely)).rows;
      expect(Number(reasons[0]?.n)).toBe(0);

      const insert = (type: string, reason: string | null) =>
        sql`INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at, waste_reason)
            VALUES (1, ${type}, -1, 9, 'WST', NOW(3), ${reason})`.execute(db.kysely);
      for (const reason of ['expired', 'spoiled', 'leftover', 'broken', 'other']) await insert('waste', reason);
      await expect(insert('waste', null)).rejects.toThrow(/chk_stock_movements_waste_reason/);
      await expect(insert('waste', 'stolen')).rejects.toThrow(/chk_stock_movements_waste_reason/);
      await expect(insert('adjustment', 'expired')).rejects.toThrow(/chk_stock_movements_waste_reason/);
      await expect(insert('lost', null)).rejects.toThrow(/chk_stock_movements_type/);

      // Run again (a failed start retried): nothing changes.
      expect(await migrateToLatest(db.kysely)).toEqual([]);
    } finally {
      await db.drop();
    }
  });
});
