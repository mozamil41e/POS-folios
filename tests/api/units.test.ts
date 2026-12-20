import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// Units of measure (owner, 2026-12-13, the restaurant manager's spec, stage A):
// each product keeps its stock in one base unit, may be bought in others, and
// weights and volumes take up to 3 decimals. (These imports open no database.)

let t: TestApp;
let admin: string;
let cashier: string;
let skuCount = 0;

const post = (url: string, body: unknown, token = admin) => request(t.app).post(url).set(bearer(token)).send(body as object);
const patch = (url: string, body: unknown, token = admin) => request(t.app).patch(url).set(bearer(token)).send(body as object);
const unitId = async (code: string) => Number((await t.one<{ id: number }>('SELECT id FROM units WHERE code = ?', [code]))?.id);
const lastAudit = async () => {
  const row = await t.one<{ action: string; entity_ref: string; details: unknown }>('SELECT action, entity_ref, details FROM audit_logs ORDER BY id DESC LIMIT 1');
  return { ...row, details: (typeof row?.details === 'string' ? JSON.parse(row.details) : row?.details) as Record<string, unknown> };
};
const newProduct = (fields: Record<string, unknown>) => {
  skuCount += 1;
  return post('/api/v1/products', { sku: `U-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  cashier = (await createUserWithRole(t.app, admin, 'cashier', 'cashier-units@test.local')).token;
});
afterAll(() => t.cleanup());

describe('the units', () => {
  it('starts with the 9 standard units, each with its code, dimension and size', async () => {
    const res = await request(t.app).get('/api/v1/units').set(bearer(admin));
    expect(res.status).toBe(200);
    const units = res.body.data as Array<{ code: string; name_ar: string; dimension: string; base_size: number | null }>;
    expect(units.map((u) => [u.code, u.name_ar, u.dimension, u.base_size])).toEqual([
      ['piece', 'حبة', 'count', 1],
      ['unit', 'وحدة', 'count', 1],
      ['carton', 'كرتونة', 'package', null],
      ['box', 'صندوق', 'package', null],
      ['pack', 'عبوة', 'package', null],
      ['kg', 'كجم', 'mass', 1000],
      ['g', 'جم', 'mass', 1],
      ['l', 'لتر', 'volume', 1000],
      ['ml', 'مل', 'volume', 1],
    ]);
    // The till reads them too: whoever sees the products.
    expect((await request(t.app).get('/api/v1/units').set(bearer(cashier))).status).toBe(200);
  });

  it('adds a unit, refuses a second of the same name, a size missing or a wrong dimension, and logs it', async () => {
    const res = await post('/api/v1/units', { name_ar: 'سيخ', name_en: 'Skewer', dimension: 'count', base_size: 1 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ code: null, name_ar: 'سيخ', name_en: 'Skewer', dimension: 'count', base_size: 1 });
    expect(await lastAudit()).toMatchObject({ action: 'unit.create', entity_ref: 'سيخ' });

    expect((await post('/api/v1/units', { name_ar: 'سيخ', dimension: 'count', base_size: 1 })).body.error).toMatchObject({ code: 'UNIT_EXISTS' });
    expect((await post('/api/v1/units', { name_ar: 'طن', dimension: 'mass' })).body.error).toMatchObject({ details: { field: 'base_size' } });
    expect((await post('/api/v1/units', { name_ar: 'برميل', dimension: 'barrel' })).body.error).toMatchObject({ details: { field: 'dimension', reason: 'INVALID_CHOICE' } });
    expect((await post('/api/v1/units', { name_ar: 'Tray', dimension: 'package' })).body.error).toMatchObject({ details: { field: 'name_ar', reason: 'ARABIC_REQUIRED' } });
    // A package's size is set per product: one sent is not kept.
    expect((await post('/api/v1/units', { name_ar: 'صينية', dimension: 'package', base_size: 20 })).body.data).toMatchObject({ base_size: null });
    // Only who manages the products adds one.
    expect((await post('/api/v1/units', { name_ar: 'ربطة', dimension: 'package' }, cashier)).status).toBe(403);
  });

  it('renames a unit, and the products kept in it take the new name; a standard unit is still found by its code', async () => {
    const piece = await unitId('piece');
    const product = (await newProduct({ base_unit_id: piece })).body.data;
    expect(product).toMatchObject({ base_unit_id: piece, unit_ar: 'حبة', unit_en: 'Piece' });

    const res = await patch(`/api/v1/units/${piece}`, { name_ar: 'قطعة', name_en: 'Pcs' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ code: 'piece', name_ar: 'قطعة', name_en: 'Pcs', dimension: 'count' });
    expect(await t.one('SELECT unit_ar, unit_en FROM products WHERE id = ?', [product.id])).toEqual({ unit_ar: 'قطعة', unit_en: 'Pcs' });
    expect(await lastAudit()).toMatchObject({ action: 'unit.update', details: { changes: { name_ar: { from: 'حبة', to: 'قطعة' } } } });

    // A product typed with the old name still lands on the piece.
    const typed = (await newProduct({ unit_ar: 'حبة' })).body.data;
    expect(typed.base_unit_id).toBe(piece);
    await patch(`/api/v1/units/${piece}`, { name_ar: 'حبة', name_en: 'Piece' });
    expect((await patch('/api/v1/units/99999', { name_ar: 'شيء' })).status).toBe(404);
  });
});

describe("a product's base unit", () => {
  it('copies the unit names onto the product, and a typed unit text finds or adds its unit', async () => {
    const kg = await unitId('kg');
    expect((await newProduct({ base_unit_id: kg })).body.data).toMatchObject({ base_unit_id: kg, unit_ar: 'كجم', unit_en: 'kg' });
    // The old way still works: "كيلو" is the kg; a new word becomes a package of that name.
    expect((await newProduct({ unit_ar: 'كيلو' })).body.data.base_unit_id).toBe(kg);
    const tray = (await newProduct({ unit_ar: 'طبق كرتون' })).body.data;
    expect(await t.one('SELECT name_ar, dimension FROM units WHERE id = ?', [tray.base_unit_id])).toEqual({ name_ar: 'طبق كرتون', dimension: 'package' });
    // Neither: the piece.
    expect((await newProduct({})).body.data.base_unit_id).toBe(await unitId('piece'));
    expect((await newProduct({ base_unit_id: 99999 })).body.error).toMatchObject({ details: { field: 'base_unit_id', reason: 'NOT_FOUND' } });
  });

  it('changes while the product has no records, never after (decision 2)', async () => {
    const product = (await newProduct({ base_unit_id: await unitId('piece') })).body.data;
    const changed = await patch(`/api/v1/products/${product.id}`, { base_unit_id: await unitId('kg') });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toMatchObject({ unit_ar: 'كجم', unit_en: 'kg' });

    expect((await post('/api/v1/stock-movements', { product_id: product.id, type: 'adjustment', qty: 2 })).status).toBe(201);
    const refused = await patch(`/api/v1/products/${product.id}`, { base_unit_id: await unitId('g') });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'PRODUCT_UNIT_LOCKED' });
    expect(await t.one('SELECT base_unit_id, stock_qty FROM products WHERE id = ?', [product.id])).toEqual({ base_unit_id: await unitId('kg'), stock_qty: 2 });
    // The same unit sent again is no change.
    expect((await patch(`/api/v1/products/${product.id}`, { base_unit_id: await unitId('kg'), sell_price: 6 })).status).toBe(200);
  });

  it('takes an opening stock and manual movements in decimals for a weight or a volume only', async () => {
    const meat = (await newProduct({ base_unit_id: await unitId('kg'), stock_qty: 2.5, cost_price: 20 })).body.data;
    expect(meat.stock_qty).toBe(2.5);
    // The opening movement keeps its cost (never shown on the screens).
    expect(await t.one('SELECT qty_delta, unit_cost FROM stock_movements WHERE product_id = ?', [meat.id])).toEqual({ qty_delta: 2.5, unit_cost: 20 });

    expect((await newProduct({ base_unit_id: await unitId('piece'), stock_qty: 2.5 })).body.error).toMatchObject({ details: { field: 'stock_qty', reason: 'NOT_INTEGER' } });
    expect((await newProduct({ base_unit_id: await unitId('kg'), stock_qty: 1.2345 })).body.error).toMatchObject({ details: { field: 'stock_qty', reason: 'TOO_MANY_DECIMALS' } });

    expect((await post('/api/v1/stock-movements', { product_id: meat.id, type: 'adjustment', qty: -0.75 })).status).toBe(201);
    expect(await t.one('SELECT stock_qty FROM products WHERE id = ?', [meat.id])).toEqual({ stock_qty: 1.75 });
    const pieces = (await newProduct({ base_unit_id: await unitId('piece'), stock_qty: 4 })).body.data;
    expect((await post('/api/v1/stock-movements', { product_id: pieces.id, type: 'adjustment', qty: -0.5 })).body.error).toMatchObject({ details: { reason: 'NOT_INTEGER' } });
    expect((await post('/api/v1/stock-movements', { product_id: meat.id, type: 'adjustment', qty: 0.0001 })).body.error).toMatchObject({ details: { reason: 'TOO_MANY_DECIMALS' } });

    // The movements the screens read carry no cost.
    const listed = (await request(t.app).get(`/api/v1/stock-movements?product_id=${meat.id}`).set(bearer(admin))).body.data as Array<Record<string, unknown>>;
    expect(listed.length).toBeGreaterThan(0);
    for (const m of listed) expect(m).not.toHaveProperty('unit_cost');
  });
});

describe("a product's purchase units", () => {
  it('keeps a factor for a package, works out the factor of a unit of the same dimension, and lists them with the product', async () => {
    const piece = await unitId('piece');
    const carton = await unitId('carton');
    const res = await newProduct({ base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 36, is_default: true }] });
    expect(res.status).toBe(201);
    expect(res.body.data.purchase_units).toEqual([{ unit_id: carton, factor: 36, weighed: 0, is_default: 1 }]);

    // kg for a product kept in grams: 1000, whatever was sent.
    const g = await unitId('g');
    const kg = await unitId('kg');
    const flour = (await newProduct({ base_unit_id: g, purchase_units: [{ unit_id: kg, factor: 5 }] })).body.data;
    expect(flour.purchase_units).toEqual([{ unit_id: kg, factor: 1000, weighed: 0, is_default: 0 }]);
    // A carton weighed on receipt has no factor.
    const meat = (await newProduct({ base_unit_id: g, purchase_units: [{ unit_id: carton, weighed: true }] })).body.data;
    expect(meat.purchase_units).toEqual([{ unit_id: carton, factor: null, weighed: 1, is_default: 0 }]);

    // Read back the same way, and replaced whole when sent again; not sent, kept.
    const read = (await request(t.app).get(`/api/v1/products/${res.body.data.id}`).set(bearer(admin))).body.data;
    expect(read.purchase_units).toEqual([{ unit_id: carton, factor: 36, weighed: 0, is_default: 1 }]);
    const box = await unitId('box');
    expect((await patch(`/api/v1/products/${res.body.data.id}`, { purchase_units: [{ unit_id: box, factor: 12 }] })).body.data.purchase_units).toEqual([
      { unit_id: box, factor: 12, weighed: 0, is_default: 0 },
    ]);
    expect(await lastAudit()).toMatchObject({ action: 'product.update' });
    expect((await patch(`/api/v1/products/${res.body.data.id}`, { sell_price: 7 })).body.data.purchase_units).toHaveLength(1);
    expect((await patch(`/api/v1/products/${res.body.data.id}`, { purchase_units: [] })).body.data.purchase_units).toEqual([]);
  });

  it('refuses the base unit itself, a package without its factor, a weight for a product counted in pieces, twice the same unit, and any for a dish', async () => {
    const piece = await unitId('piece');
    const carton = await unitId('carton');
    const kg = await unitId('kg');
    const problem = async (fields: Record<string, unknown>) => (await newProduct(fields)).body.error?.details;

    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: piece, factor: 1 }] })).toMatchObject({ field: 'purchase_units.0.unit_id', reason: 'IS_BASE_UNIT' });
    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: carton }] })).toMatchObject({ field: 'purchase_units.0.factor', reason: 'FACTOR_REQUIRED' });
    // The spec's incompatible units: kilograms of a product counted in pieces, until a piece's weight is known.
    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: kg }] })).toMatchObject({ field: 'purchase_units.0.factor', reason: 'FACTOR_REQUIRED' });
    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 6 }, { unit_id: carton, factor: 12 }] })).toMatchObject({
      field: 'purchase_units.1.unit_id',
      reason: 'DUPLICATE',
    });
    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 0 }] })).toMatchObject({ field: 'purchase_units.0.factor', reason: 'MUST_BE_POSITIVE' });
    expect(await problem({ base_unit_id: piece, purchase_units: [{ unit_id: 99999, factor: 2 }] })).toMatchObject({ field: 'purchase_units.0.unit_id', reason: 'NOT_FOUND' });
    expect(
      await problem({ base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 6, is_default: true }, { unit_id: kg, factor: 2, is_default: true }] })
    ).toMatchObject({ field: 'purchase_units', reason: 'INVALID_CHOICE' });
    expect(await problem({ kind: 'dish', base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 6 }] })).toMatchObject({ field: 'purchase_units', reason: 'NOT_STOCKED' });
    expect(Number((await t.one<{ n: number }>("SELECT COUNT(*) AS n FROM products WHERE name_ar = 'مادة' AND kind = 'dish'"))?.n)).toBe(0);
  });

  it('checks the purchase units again when the base unit changes', async () => {
    const piece = await unitId('piece');
    const kg = await unitId('kg');
    const g = await unitId('g');
    const product = (await newProduct({ base_unit_id: g, purchase_units: [{ unit_id: kg }] })).body.data;
    // Counted in pieces from now on, kilograms need a piece's weight.
    const res = await patch(`/api/v1/products/${product.id}`, { base_unit_id: piece });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toMatchObject({ field: 'purchase_units.0.factor', reason: 'FACTOR_REQUIRED' });
    expect(await t.one('SELECT base_unit_id FROM products WHERE id = ?', [product.id])).toEqual({ base_unit_id: g });

    // A carton of 36 pieces is not 36 kg: its factor is sent again for the new unit.
    const carton = await unitId('carton');
    const water = (await newProduct({ base_unit_id: piece, purchase_units: [{ unit_id: carton, factor: 36 }] })).body.data;
    const kgNow = await patch(`/api/v1/products/${water.id}`, { base_unit_id: await unitId('kg') });
    expect(kgNow.body.error.details).toMatchObject({ field: 'purchase_units.0.factor', reason: 'FACTOR_REQUIRED' });
    const sent = await patch(`/api/v1/products/${water.id}`, { base_unit_id: await unitId('kg'), purchase_units: [{ unit_id: carton, factor: 18 }] });
    expect(sent.body.data.purchase_units).toEqual([{ unit_id: carton, factor: 18, weighed: 0, is_default: 0 }]);
    // Grams to kilograms: the kg unit converts by itself, a weighed carton stays weighed.
    const meat = (await newProduct({ base_unit_id: g, purchase_units: [{ unit_id: carton, weighed: true }] })).body.data;
    const inKg = await patch(`/api/v1/products/${meat.id}`, { base_unit_id: await unitId('kg') });
    expect(inKg.body.data.purchase_units).toEqual([{ unit_id: carton, factor: null, weighed: 1, is_default: 0 }]);
  });
});

const server = testServer();

describe.skipIf(!server)('migration 011 on a database that already has products (decision 2)', () => {
  it('gives each product the unit its text names, and changes no quantity, cost or text', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const before = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '011-units'));
      await migrateToLatest(db.kysely, { migrations: before });
      const old: Array<[number, string, string, number, number]> = [
        [1, 'حبة', 'Pcs', 12, 1.5],
        [2, 'كيلو', 'Kg', 7.25, 20],
        [3, 'كرتونه', 'Carton', 4, 30],
        [4, 'سيخ', 'Skewer', 20, 2.75],
        [5, 'ربطة', 'Pcs', 3, 1],
        [6, '', 'Bottle', 9, 2],
        [7, 'لتر', 'L', 0.5, 4],
      ];
      for (const [id, ar, en, qty, cost] of old) {
        await sql`INSERT INTO products (id, sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, cost_price, sell_price, stock_qty, created_at, updated_at)
                  VALUES (${id}, ${`OLD-${id}`}, 'صنف', 'Item', 'عام', 'General', ${ar}, ${en}, ${cost}, 2, ${qty}, NOW(3), NOW(3))`.execute(db.kysely);
      }
      expect(await migrateToLatest(db.kysely)).toEqual(['011-units', '012-purchase-units', '013-recipes', '014-production', '015-waste', '016-order-type', '017-shifts', '018-shift-midnight-close']);

      const rows = (
        await sql<{ id: number; unit_ar: string; unit_en: string; stock_qty: number; cost_price: number; code: string | null; name_ar: string; name_en: string; dimension: string }>`
          SELECT p.id, p.unit_ar, p.unit_en, p.stock_qty, p.cost_price, u.code, u.name_ar, u.name_en, u.dimension
          FROM products p JOIN units u ON u.id = p.base_unit_id ORDER BY p.id`.execute(db.kysely)
      ).rows;
      expect(rows.map((r) => [Number(r.id), r.unit_ar, r.unit_en, Number(r.stock_qty), Number(r.cost_price)])).toEqual(
        old.map(([id, ar, en, qty, cost]) => [id, ar, en, qty, cost])
      );
      expect(rows.map((r) => [r.code, r.name_ar, r.name_en, r.dimension])).toEqual([
        ['piece', 'حبة', 'Piece', 'count'],
        ['kg', 'كجم', 'kg', 'mass'],
        ['carton', 'كرتونة', 'Carton', 'package'],
        // A word that is no standard unit: a package of that name, its English name kept...
        [null, 'سيخ', 'Skewer', 'package'],
        // ...unless the English text was the form's "Pcs".
        [null, 'ربطة', '', 'package'],
        // No Arabic text: the English decides, and "Bottle" is none of the standard ones.
        ['piece', 'حبة', 'Piece', 'count'],
        ['l', 'لتر', 'L', 'volume'],
      ]);

      // Run again (a failed start retried): nothing changes.
      expect(await migrateToLatest(db.kysely)).toEqual([]);
      expect(Number((await sql<{ n: number }>`SELECT COUNT(*) AS n FROM units`.execute(db.kysely)).rows[0]?.n)).toBe(11);
    } finally {
      await db.drop();
    }
  });
});
