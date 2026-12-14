import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// Recipes and production (owner, 2026-12-13, the restaurant manager's spec,
// stage B, acceptance tests 4 to 6; decisions B1 B2 B3 all (a)). A batch takes
// exactly what the recipe says, every ingredient is checked before any is
// taken, and what it made comes in at what its ingredients cost. Every figure
// is worked out by hand in the comments.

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
    .send({ sku: `PR-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
  expect(res.status).toBe(201);
  return res.body.data.id as number;
};
const writeRecipe = (productId: number, body: Record<string, unknown>, token = admin) =>
  request(t.app).put(`/api/v1/products/${productId}/recipe`).set(bearer(token)).send(body);
const make = (productId: number, qty: number | string, token = admin) =>
  request(t.app).post('/api/v1/production-batches').set(bearer(token)).send({ product_id: productId, qty });
const voidBatch = (id: number, reason = 'سُجّلت بالخطأ') =>
  request(t.app).post(`/api/v1/production-batches/${id}/void`).set(bearer(admin)).send({ reason });
const stockOf = async (id: number) => (await t.one<{ stock_qty: number; cost_price: number }>('SELECT stock_qty, cost_price FROM products WHERE id = ?', [id]))!;
const movementsOf = (id: number) =>
  t.all<{ type: string; qty_delta: number; balance_after: number; unit_cost: number; reference_no: string }>(
    'SELECT type, qty_delta, balance_after, unit_cost, reference_no FROM stock_movements WHERE product_id = ? ORDER BY id',
    [id]
  );
const sell = (productId: number, qty: number) =>
  request(t.app)
    .post('/api/invoices')
    .set(bearer(admin))
    .send({ items: [{ product_id: productId, qty }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });

// The manager's skewers: 120 g of meat, 45 g of marinade, 5 ml of oil and 2 breads each.
let meat: number;
let marinade: number;
let oil: number;
let bread: number;
let skewer: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  for (const row of await t.all<{ id: number; code: string }>('SELECT id, code FROM units WHERE code IS NOT NULL')) units[row.code] = Number(row.id);
  // Opening stock at their cost per base unit: meat 20 a kg (0.02 a gram), marinade 10 a kg, oil 9 a litre, bread 0.25.
  meat = await product({ name_ar: 'لحم', base_unit_id: units.g, cost_price: 0.02, stock_qty: 5000 });
  marinade = await product({ name_ar: 'تتبيلة', base_unit_id: units.g, cost_price: 0.01, stock_qty: 2000 });
  oil = await product({ name_ar: 'زيت', base_unit_id: units.ml, cost_price: 0.009, stock_qty: 1000 });
  bread = await product({ name_ar: 'خبز', base_unit_id: units.piece, cost_price: 0.25, stock_qty: 100 });
  skewer = await product({ name_ar: 'سيخ أقاشي', kind: 'prepared', base_unit_id: units.piece, sell_price: 15 });
});
afterAll(() => t.cleanup());

describe('a recipe', () => {
  it('keeps each line in its ingredient base unit and as written (0.12 kg of meat is 120 g)', async () => {
    const res = await writeRecipe(skewer, {
      yield_qty: 1,
      notes: 'سيخ واحد',
      lines: [
        { component_id: meat, qty: 0.12, unit_id: units.kg },
        { component_id: marinade, qty: 45 },
        { component_id: oil, qty: 5, unit_id: units.ml },
        { component_id: bread, qty: 2 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      product_id: skewer,
      yield_qty: 1,
      notes: 'سيخ واحد',
      lines: [
        { component_id: meat, qty: 120, unit_id: units.kg, unit_qty: 0.12 },
        { component_id: marinade, qty: 45, unit_id: units.g, unit_qty: 45 },
        { component_id: oil, qty: 5, unit_id: units.ml, unit_qty: 5 },
        { component_id: bread, qty: 2, unit_id: units.piece, unit_qty: 2 },
      ],
    });
    const list = await request(t.app).get('/api/v1/recipes').set(bearer(admin));
    expect(list.body.data.map((r: { product_id: number }) => r.product_id)).toEqual([skewer]);
    const log = await t.one<{ action: string; entity_ref: string }>("SELECT action, entity_ref FROM audit_logs WHERE action = 'recipe.update' ORDER BY id DESC LIMIT 1");
    expect(log?.entity_ref).toContain('سيخ أقاشي');
  });

  it('refuses what a recipe cannot hold, naming the line', async () => {
    const dish = await product({ name_ar: 'طبق', kind: 'dish' });
    const problem = async (lines: unknown[], extra: Record<string, unknown> = {}) => {
      const res = await writeRecipe(skewer, { lines, ...extra });
      return [res.status, res.body.error?.details?.field, res.body.error?.details?.reason];
    };
    expect(await problem([{ component_id: skewer, qty: 1 }])).toEqual([400, 'lines.0.component_id', 'SELF_REFERENCE']);
    expect(await problem([{ component_id: meat, qty: 1 }, { component_id: dish, qty: 1 }])).toEqual([400, 'lines.1.component_id', 'NOT_STOCKED']);
    // Kilograms of bread counted in pieces: the spec's incompatible case.
    expect(await problem([{ component_id: bread, qty: 1, unit_id: units.kg }])).toEqual([400, 'lines.0.unit_id', 'UNIT_INCOMPATIBLE']);
    expect(await problem([{ component_id: meat, qty: 1 }, { component_id: meat, qty: 2 }])).toEqual([400, 'lines.1.component_id', 'DUPLICATE']);
    expect(await problem([{ component_id: meat, qty: 0 }])).toEqual([400, 'lines.0.qty', 'MUST_BE_POSITIVE']);
    expect(await problem([])).toEqual([400, 'lines', 'REQUIRED']);
    // A skewer is counted whole: a recipe cannot make half of one.
    expect(await problem([{ component_id: meat, qty: 1 }], { yield_qty: 1.5 })).toEqual([400, 'yield_qty', 'NOT_INTEGER']);
    // Only a prepared product has a recipe.
    const res = await writeRecipe(meat, { lines: [{ component_id: oil, qty: 1 }] });
    expect([res.status, res.body.error.code]).toEqual([409, 'PRODUCT_NOT_PREPARED']);
  });
});

describe('acceptance test 4: 20 skewers', () => {
  it('takes 2400 g, 900 g, 100 ml and 40 breads, and adds 20 skewers at 3.395 each', async () => {
    const res = await make(skewer, 20);
    expect(res.status).toBe(201);
    // 2400 × 0.02 = 48; 900 × 0.01 = 9; 100 × 0.009 = 0.9; 40 × 0.25 = 10: 67.9 for 20, 3.395 each.
    expect(res.body.data).toMatchObject({
      batch_number: `PRD-${year}-00001`,
      product_id: skewer,
      qty: 20,
      yield_qty: 1,
      unit_cost: 3.395,
      total_cost: 67.9,
      status: 'active',
      created_by_name: 'Owner Admin',
      lines: [
        { component_id: meat, qty: 2400, unit_cost: 0.02, line_cost: 48 },
        { component_id: marinade, qty: 900, unit_cost: 0.01, line_cost: 9 },
        { component_id: oil, qty: 100, unit_cost: 0.009, line_cost: 0.9 },
        { component_id: bread, qty: 40, unit_cost: 0.25, line_cost: 10 },
      ],
    });
    expect(await stockOf(meat)).toEqual({ stock_qty: 2600, cost_price: 0.02 });
    expect(await stockOf(marinade)).toEqual({ stock_qty: 1100, cost_price: 0.01 });
    expect(await stockOf(oil)).toEqual({ stock_qty: 900, cost_price: 0.009 });
    expect(await stockOf(bread)).toEqual({ stock_qty: 60, cost_price: 0.25 });
    expect(await stockOf(skewer)).toEqual({ stock_qty: 20, cost_price: 3.395 });
    expect((await movementsOf(meat)).at(-1)).toEqual({ type: 'production_out', qty_delta: -2400, balance_after: 2600, unit_cost: 0.02, reference_no: `PRD-${year}-00001` });
    expect(await movementsOf(skewer)).toEqual([{ type: 'production_in', qty_delta: 20, balance_after: 20, unit_cost: 3.395, reference_no: `PRD-${year}-00001` }]);
    const log = await t.one<{ details: string }>("SELECT details FROM audit_logs WHERE action = 'production.create'");
    expect(JSON.parse(log!.details)).toMatchObject({ product_id: skewer, qty: 20, unit_cost: 3.395, total_cost: 67.9 });
  });
});

describe('acceptance test 5: selling 3 skewers', () => {
  it('leaves 17 and moves no raw material', async () => {
    const before = await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM stock_movements WHERE product_id IN (?, ?, ?, ?)', [meat, marinade, oil, bread]);
    const res = await sell(skewer, 3);
    expect(res.status).toBe(201);
    expect((await stockOf(skewer)).stock_qty).toBe(17);
    expect((await movementsOf(skewer)).at(-1)).toMatchObject({ type: 'sale', qty_delta: -3, balance_after: 17 });
    const after = await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM stock_movements WHERE product_id IN (?, ?, ?, ?)', [meat, marinade, oil, bread]);
    expect(Number(after?.n)).toBe(Number(before?.n));
    // A sale of more than is made is refused as for any product held in stock.
    const short = await sell(skewer, 18);
    expect([short.status, short.body.code]).toEqual([400, 'INSUFFICIENT_STOCK']);
  });
});

describe('acceptance test 6: not enough ingredients', () => {
  it('refuses the whole batch, lists every short ingredient, and takes nothing', async () => {
    const stocks = await Promise.all([meat, marinade, oil, bread, skewer].map(stockOf));
    const movements = await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM stock_movements');
    // 30 skewers: 3600 g of meat (2600 held) and 1350 g of marinade (1100 held); oil 150 of 900 and bread 60 of 60 are enough.
    const res = await make(skewer, 30);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRODUCTION_SHORTAGE');
    expect(res.body.error.details.shortages).toEqual([
      { product_id: meat, sku: expect.any(String), name_ar: 'لحم', name_en: 'لحم', unit_ar: 'جم', unit_en: expect.any(String), needed: 3600, available: 2600 },
      { product_id: marinade, sku: expect.any(String), name_ar: 'تتبيلة', name_en: 'تتبيلة', unit_ar: 'جم', unit_en: expect.any(String), needed: 1350, available: 1100 },
    ]);
    expect(await Promise.all([meat, marinade, oil, bread, skewer].map(stockOf))).toEqual(stocks);
    expect(Number((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM stock_movements'))?.n)).toBe(Number(movements?.n));
    expect(Number((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM production_batches'))?.n)).toBe(1);
  });
});

describe('a recipe changed later', () => {
  it('leaves the batches made before as they were made', async () => {
    const res = await writeRecipe(skewer, {
      yield_qty: 1,
      lines: [
        { component_id: meat, qty: 150 },
        { component_id: marinade, qty: 45 },
        { component_id: oil, qty: 5 },
        { component_id: bread, qty: 2 },
      ],
    });
    expect(res.status).toBe(200);
    const log = await t.one<{ details: string }>("SELECT details FROM audit_logs WHERE action = 'recipe.update' ORDER BY id DESC LIMIT 1");
    expect(JSON.parse(log!.details).before.lines[0]).toEqual({ component_id: meat, qty: 120 });
    const batch = await request(t.app).get('/api/v1/production-batches/1').set(bearer(admin));
    expect(batch.body.data.lines[0]).toMatchObject({ component_id: meat, qty: 2400 });
    // The same recipe sent again changes nothing and logs nothing.
    const count = await t.one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'recipe.update'");
    await writeRecipe(skewer, { lines: [{ component_id: meat, qty: 150 }, { component_id: marinade, qty: 45 }, { component_id: oil, qty: 5 }, { component_id: bread, qty: 2 }] });
    expect(Number((await t.one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'recipe.update'"))?.n)).toBe(Number(count?.n));
  });
});

describe('voiding a batch (decision 4a)', () => {
  it('is refused once part of what it made was sold', async () => {
    // Batch 1 made 20; 3 were sold, 17 are left.
    const res = await voidBatch(1);
    expect([res.status, res.body.error.code, res.body.error.details.available]).toEqual([400, 'INSUFFICIENT_STOCK', 17]);
    expect((await stockOf(skewer)).stock_qty).toBe(17);
  });

  it('takes out what it made and puts its ingredients back, at the costs it kept', async () => {
    // 5 skewers of the new recipe: 750 g of meat, 225 g of marinade, 25 ml of oil, 10 breads.
    const made = await make(skewer, 5);
    expect(made.status).toBe(201);
    expect(made.body.data.batch_number).toBe(`PRD-${year}-00002`);
    expect((await stockOf(meat)).stock_qty).toBe(1850);
    expect((await stockOf(skewer)).stock_qty).toBe(22);

    const res = await voidBatch(made.body.data.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'void', void_reason: 'سُجّلت بالخطأ', voided_by_name: 'Owner Admin' });
    expect(await stockOf(meat)).toEqual({ stock_qty: 2600, cost_price: 0.02 });
    expect(await stockOf(marinade)).toEqual({ stock_qty: 1100, cost_price: 0.01 });
    expect(await stockOf(oil)).toEqual({ stock_qty: 900, cost_price: 0.009 });
    expect(await stockOf(bread)).toEqual({ stock_qty: 60, cost_price: 0.25 });
    expect(await stockOf(skewer)).toEqual({ stock_qty: 17, cost_price: 3.395 });
    expect((await movementsOf(skewer)).at(-1)).toMatchObject({ type: 'production_void', qty_delta: -5, balance_after: 17 });
    expect((await movementsOf(meat)).at(-1)).toMatchObject({ type: 'production_void', qty_delta: 750, balance_after: 2600 });

    const again = await voidBatch(made.body.data.id);
    expect([again.status, again.body.error.code]).toEqual([409, 'PRODUCTION_VOID']);
    const empty = await request(t.app).post(`/api/v1/production-batches/${made.body.data.id}/void`).set(bearer(admin)).send({ reason: '' });
    expect(empty.body.error.code).toBe('VOID_REASON_REQUIRED');
    const log = await t.one<{ details: string }>("SELECT details FROM audit_logs WHERE action = 'production.void'");
    expect(JSON.parse(log!.details)).toMatchObject({ reason: 'سُجّلت بالخطأ', qty: 5 });
  });

  it('lists the batches newest first', async () => {
    const res = await request(t.app).get('/api/v1/production-batches').set(bearer(admin));
    expect(res.body.data.map((b: { batch_number: string; status: string }) => [b.batch_number, b.status])).toEqual([
      [`PRD-${year}-00002`, 'void'],
      [`PRD-${year}-00001`, 'active'],
    ]);
    expect(res.body.meta.total).toBe(2);
    const missing = await request(t.app).get('/api/v1/production-batches/999').set(bearer(admin));
    expect([missing.status, missing.body.error.code]).toEqual([404, 'PRODUCTION_BATCH_NOT_FOUND']);
  });
});

describe('part of a piece (decision B2)', () => {
  it('refuses a quantity that needs part of a bread, and makes one that takes whole ones', async () => {
    // 3 sandwiches to one bread: 2 would take 0.667 of a bread.
    const sandwich = await product({ name_ar: 'ساندويتش', kind: 'prepared', base_unit_id: units.piece });
    expect((await writeRecipe(sandwich, { yield_qty: 3, lines: [{ component_id: bread, qty: 1 }] })).status).toBe(200);
    const part = await make(sandwich, 2);
    expect([part.status, part.body.error.code]).toEqual([400, 'PRODUCTION_PART_OF_PIECE']);
    expect(part.body.error.details.parts).toEqual([expect.objectContaining({ product_id: bread, needed: 0.667 })]);
    const whole = await make(sandwich, 3);
    expect(whole.status).toBe(201);
    expect(whole.body.data.lines).toEqual([expect.objectContaining({ component_id: bread, qty: 1, line_cost: 0.25 })]);
    // 0.25 for 3: 0.083333 each.
    expect(whole.body.data.unit_cost).toBe(0.083333);
    // A skewer is counted whole: half of one is refused before anything is read.
    const half = await make(skewer, 1.5);
    expect([half.status, half.body.error.details.reason]).toEqual([400, 'NOT_INTEGER']);
  });
});

describe('what a prepared product is not', () => {
  it('is never bought, nor given purchase units', async () => {
    const supplier = (await request(t.app).post('/api/v1/suppliers').set(bearer(admin)).send({ name_ar: 'مورد' })).body.data.id as number;
    const res = await request(t.app)
      .post('/api/v1/purchases')
      .set(bearer(admin))
      .send({ supplier_id: supplier, payment_status: 'paid', items: [{ product_id: bread, qty: 10, unit_cost: 0.25, tax_rate: 15 }, { product_id: skewer, qty: 1, unit_cost: 3, tax_rate: 15 }] });
    expect([res.status, res.body.error.code, res.body.error.details.line]).toEqual([400, 'PRODUCT_NOT_PURCHASABLE', 2]);
    const units_ = await request(t.app)
      .patch(`/api/v1/products/${skewer}`)
      .set(bearer(admin))
      .send({ purchase_units: [{ unit_id: units.box, factor: 10 }] });
    expect([units_.status, units_.body.error.details.field, units_.body.error.details.reason]).toEqual([400, 'purchase_units', 'NOT_PURCHASABLE']);
  });

  it('takes an opening stock and a count adjustment (decision B3)', async () => {
    const tray = await product({ name_ar: 'صينية', kind: 'prepared', base_unit_id: units.piece, cost_price: 4, stock_qty: 5 });
    expect((await stockOf(tray)).stock_qty).toBe(5);
    const res = await request(t.app).post('/api/v1/stock-movements').set(bearer(admin)).send({ product_id: tray, type: 'adjustment', qty: -1, notes: 'جرد' });
    expect(res.status).toBe(201);
    expect((await stockOf(tray)).stock_qty).toBe(4);
  });

  it('needs a recipe before a batch', async () => {
    const empty = await product({ name_ar: 'بلا وصفة', kind: 'prepared', base_unit_id: units.piece });
    const res = await make(empty, 1);
    expect([res.status, res.body.error.code]).toEqual([409, 'RECIPE_REQUIRED']);
    const notPrepared = await make(meat, 1);
    expect([notPrepared.status, notPrepared.body.error.code]).toEqual([409, 'PRODUCT_NOT_PREPARED']);
  });

  it('keeps an ingredient of a recipe from being deleted', async () => {
    const salt = await product({ name_ar: 'ملح', kind: 'raw', base_unit_id: units.g, sell_price: 0 });
    const pot = await product({ name_ar: 'قدر', kind: 'prepared', base_unit_id: units.piece });
    expect((await writeRecipe(pot, { lines: [{ component_id: salt, qty: 5 }] })).status).toBe(200);
    const res = await request(t.app).delete(`/api/v1/products/${salt}`).set(bearer(admin));
    expect([res.status, res.body.error.code]).toEqual([409, 'PRODUCT_IN_RECIPE']);
  });
});

describe('who may produce (decision 3a)', () => {
  it('refuses the cashier, and shows a kitchen user quantities without costs', async () => {
    const cashier = await createUserWithRole(t.app, admin, 'cashier', 'cashier@test.local');
    expect((await request(t.app).get('/api/v1/recipes').set(bearer(cashier.token))).status).toBe(403);
    expect((await make(skewer, 1, cashier.token)).status).toBe(403);

    const role = await request(t.app).post('/api/v1/roles').set(bearer(admin)).send({ name_ar: 'المطبخ', permissions: ['production.manage'] });
    expect(role.status).toBe(201);
    const user = await request(t.app)
      .post('/api/v1/users')
      .set(bearer(admin))
      .send({ full_name: 'Kitchen', email: 'kitchen@test.local', password: 'kitchen-pass-1', role_id: role.body.data.id });
    expect(user.status).toBe(201);
    const kitchen = (await request(t.app).post('/api/v1/auth/login').send({ email: 'kitchen@test.local', password: 'kitchen-pass-1' })).body.data.token as string;
    const res = await make(skewer, 1, kitchen);
    expect(res.status).toBe(201);
    expect(res.body.data.created_by_name).toBe('Kitchen');
    expect(res.body.data).not.toHaveProperty('unit_cost');
    expect(res.body.data).not.toHaveProperty('total_cost');
    expect(res.body.data.lines[0]).not.toHaveProperty('unit_cost');
    // The screen route answers the products changed, without their costs for this user.
    const screen = await request(t.app).post('/api/production-batches').set(bearer(kitchen)).send({ product_id: skewer, qty: 1 });
    expect(screen.status).toBe(201);
    expect(screen.body.batch).not.toHaveProperty('total_cost');
    expect(screen.body.products.find((p: { id: number }) => p.id === skewer)).not.toHaveProperty('cost_price');
  });
});

describe('two batches at the same moment', () => {
  it('lets one take the meat and refuses the other, as a sale would', async () => {
    const mince = await product({ name_ar: 'لحم مفروم', base_unit_id: units.g, cost_price: 0.03, stock_qty: 1500 });
    const kofta = await product({ name_ar: 'كفتة', kind: 'prepared', base_unit_id: units.piece });
    expect((await writeRecipe(kofta, { lines: [{ component_id: mince, qty: 100 }] })).status).toBe(200);
    // 10 kofta take 1000 g each time: 1500 g holds one batch.
    const results = await Promise.all([make(kofta, 10), make(kofta, 10)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(mince)).toEqual({ stock_qty: 500, cost_price: 0.03 });
    expect(await stockOf(kofta)).toEqual({ stock_qty: 10, cost_price: 3 });
  });

  it('keeps every product stock equal to the sum of its movements', async () => {
    const rows = await t.all<{ id: number; stock_qty: number; moved: number | null }>(
      'SELECT p.id, p.stock_qty, (SELECT SUM(m.qty_delta) FROM stock_movements m WHERE m.product_id = p.id) AS moved FROM products p'
    );
    expect(rows.filter((r) => Number(r.stock_qty) !== Number(r.moved ?? 0))).toEqual([]);
  });
});

const server = testServer();

// The owner's condition with the approval: no migration changes a quantity or a
// movement already recorded. 013 and 014 widen two CHECK constraints and add
// tables; what was there stays exactly as it was.
describe.skipIf(!server)('migrations 013 and 014 on a database that already has products and movements', () => {
  it('keeps every product and movement as it was, and then takes the new kind and movement types', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const before = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '013-recipes'));
      // Up to stage B only: 015 (waste, stage C) is tested in waste.test.ts.
      const throughB = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name <= '014-production'));
      await migrateToLatest(db.kysely, { migrations: before });
      const kinds = ['stocked', 'dish', 'raw'];
      for (const [index, kind] of kinds.entries()) {
        const id = index + 1;
        await sql`INSERT INTO products (id, sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, base_unit_id, cost_price, sell_price, stock_qty, kind, created_at, updated_at)
                  VALUES (${id}, ${`OLD-${id}`}, 'صنف', 'Item', 'عام', 'General', 'حبة', 'Pcs', (SELECT id FROM units WHERE code = 'piece'), 1.5, 2, ${kind === 'dish' ? 0 : 10}, ${kind}, NOW(3), NOW(3))`.execute(db.kysely);
      }
      for (const type of ['purchase', 'sale', 'adjustment', 'return', 'purchase_void']) {
        await sql`INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at)
                  VALUES (1, ${type}, 1, 10, 'OLD', NOW(3))`.execute(db.kysely);
      }
      const read = async () => ({
        products: (await sql`SELECT id, kind, stock_qty, cost_price, unit_ar FROM products ORDER BY id`.execute(db.kysely)).rows,
        movements: (await sql`SELECT id, product_id, type, qty_delta, balance_after, unit_cost FROM stock_movements ORDER BY id`.execute(db.kysely)).rows,
      });
      const kept = await read();

      expect(await migrateToLatest(db.kysely, { migrations: throughB })).toEqual(['013-recipes', '014-production']);
      expect(await read()).toEqual(kept);

      // The new kind and movement types are taken; anything else is still refused.
      await sql`UPDATE products SET kind = 'prepared' WHERE id = 1`.execute(db.kysely);
      for (const type of ['production_out', 'production_in', 'production_void']) {
        await sql`INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at)
                  VALUES (1, ${type}, 1, 10, 'PRD', NOW(3))`.execute(db.kysely);
      }
      await expect(sql`UPDATE products SET kind = 'other' WHERE id = 2`.execute(db.kysely)).rejects.toThrow(/chk_products_kind/);
      await expect(
        sql`INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at) VALUES (1, 'waste', -1, 9, 'X', NOW(3))`.execute(db.kysely)
      ).rejects.toThrow(/chk_stock_movements_type/);

      // Run again (a failed start retried): nothing changes.
      expect(await migrateToLatest(db.kysely, { migrations: throughB })).toEqual([]);
    } finally {
      await db.drop();
    }
  });
});
