import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Buying in units (owner, 2026-12-13, the restaurant manager's spec, stage A,
// acceptance tests 1 to 3 and the chicken by the kilo): a line is bought in a
// purchase unit and enters stock in the product's base unit, at its cost per
// base unit before VAT, averaged with what is held (decision 1). Every figure
// is worked out by hand in the comments.

let t: TestApp;
let admin: string;
let supplierId: number;
let skuCount = 0;
const units: Record<string, number> = {};

interface Line {
  product_id: number;
  qty: number | string;
  unit_cost: number;
  tax_rate?: number;
  unit_id?: number | null;
  actual_qty?: number | string | null;
  actual_unit_id?: number | null;
}

const product = async (fields: Record<string, unknown>) => {
  skuCount += 1;
  const res = await request(t.app)
    .post('/api/v1/products')
    .set(bearer(admin))
    .send({ sku: `PU-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, ...fields });
  expect(res.status).toBe(201);
  return res.body.data.id as number;
};
const buy = (items: Line[], pricesIncludeVat = false) =>
  request(t.app)
    .post('/api/v1/purchases')
    .set(bearer(admin))
    .send({ supplier_id: supplierId, payment_status: 'paid', prices_include_vat: pricesIncludeVat, items: items.map((l) => ({ tax_rate: 15, ...l })) });
const stockOf = async (id: number) => (await t.one<{ stock_qty: number; cost_price: number }>('SELECT stock_qty, cost_price FROM products WHERE id = ?', [id]))!;
const movementsOf = (id: number) =>
  t.all<{ type: string; qty_delta: number; balance_after: number; unit_cost: number }>(
    'SELECT type, qty_delta, balance_after, unit_cost FROM stock_movements WHERE product_id = ? ORDER BY id',
    [id]
  );
const problemOf = async (items: Line[]) => {
  const res = await buy(items);
  expect(res.status).toBe(400);
  return res.body.error as { code: string; details: { line: number; field: string; reason: string } };
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  supplierId = (await request(t.app).post('/api/suppliers').set(bearer(admin)).send({ name_ar: 'مورد الوحدات' })).body.supplierId;
  for (const row of await t.all<{ id: number; code: string }>('SELECT id, code FROM units WHERE code IS NOT NULL')) units[row.code] = Number(row.id);
});
afterAll(() => t.cleanup());

describe('acceptance test 1: water by the carton of 36', () => {
  it('adds 72 pieces for 2 cartons, at the cost of one piece, and a sale of 2 leaves 70', async () => {
    const water = await product({ name_ar: 'ماء', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36, is_default: true }] });
    // 2 cartons at 30.00 before VAT: 60.00 + VAT 9.00 = 69.00; one piece 60 / 72 = 0.833333.
    const res = await buy([{ product_id: water, qty: 2, unit_cost: 30, unit_id: units.carton }]);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ subtotal: 60, vat_total: 9, grand_total: 69 });
    expect(res.body.data.items[0]).toMatchObject({
      qty: 72,
      unit_cost: 0.833333,
      line_subtotal: 60,
      line_vat: 9,
      line_total: 69,
      unit_id: units.carton,
      unit_ar: 'كرتونة',
      unit_en: 'Carton',
      unit_qty: 2,
      unit_factor: 36,
      unit_price: 30,
    });
    expect(await stockOf(water)).toEqual({ stock_qty: 72, cost_price: 0.833333 });
    expect(await movementsOf(water)).toEqual([{ type: 'purchase', qty_delta: 72, balance_after: 72, unit_cost: 0.833333 }]);

    // Sold in pieces, the base unit (decision 6).
    const sale = await request(t.app)
      .post('/api/invoices')
      .set(bearer(admin))
      .send({ items: [{ product_id: water, qty: 2 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
    expect(sale.status).toBe(201);
    expect((await stockOf(water)).stock_qty).toBe(70);
    expect(await t.one('SELECT unit_cost FROM invoice_items WHERE product_id = ?', [water])).toEqual({ unit_cost: 0.833333 });
  });

  it('takes the VAT out first when the price includes it: 30.00 a carton is 26.09, one piece 0.724722', async () => {
    const water = await product({ name_ar: 'ماء صغير', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36 }] });
    // 30.00 with VAT: VAT 30 × 15 / 115 = 3.913 → 3.91, net 26.09; 26.09 / 36 = 0.724722.
    const res = await buy([{ product_id: water, qty: 1, unit_cost: 30, unit_id: units.carton }], true);
    expect(res.body.data).toMatchObject({ subtotal: 26.09, vat_total: 3.91, grand_total: 30 });
    expect(res.body.data.items[0]).toMatchObject({ qty: 36, unit_cost: 0.724722, unit_price: 30, unit_factor: 36 });
    expect(await stockOf(water)).toEqual({ stock_qty: 36, cost_price: 0.724722 });
  });
});

describe('acceptance test 2: Pepsi, a carton of 36 at 51', () => {
  it('costs a can 51 / 36 = 1.416667, and averages with the next carton', async () => {
    const pepsi = await product({ name_ar: 'بيبسي', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36 }] });
    expect((await buy([{ product_id: pepsi, qty: 1, unit_cost: 51, unit_id: units.carton }])).status).toBe(201);
    expect(await stockOf(pepsi)).toEqual({ stock_qty: 36, cost_price: 1.416667 });
    // A carton at 57 (57 / 36 = 1.583333 a can): (36 × 1.416667 + 36 × 1.583333) / 72 = 108 / 72 = 1.5.
    expect((await buy([{ product_id: pepsi, qty: 1, unit_cost: 57, unit_id: units.carton }])).status).toBe(201);
    expect(await stockOf(pepsi)).toEqual({ stock_qty: 72, cost_price: 1.5 });
  });
});

describe('acceptance test 3: a carton of meat weighed on receipt', () => {
  it('adds the actual weight in grams, 7 kg = 7000 g, at 140 / 7000 = 0.02 a gram (20 a kilo)', async () => {
    const meat = await product({ name_ar: 'لحم', kind: 'raw', sell_price: 0, base_unit_id: units.g, purchase_units: [{ unit_id: units.carton, weighed: true }] });
    const res = await buy([{ product_id: meat, qty: 1, unit_cost: 140, unit_id: units.carton, actual_qty: 7, actual_unit_id: units.kg }]);
    expect(res.status).toBe(201);
    expect(res.body.data.items[0]).toMatchObject({ qty: 7000, unit_cost: 0.02, unit_qty: 1, unit_factor: 7000, unit_price: 140, unit_ar: 'كرتونة' });
    expect(await stockOf(meat)).toEqual({ stock_qty: 7000, cost_price: 0.02 });

    // The next carton weighs 6.5 kg, entered in grams this time, at 143: 0.022 a gram.
    // (7000 × 0.02 + 6500 × 0.022) / 13500 = 283 / 13500 = 0.020963
    const next = await buy([{ product_id: meat, qty: 1, unit_cost: 143, unit_id: units.carton, actual_qty: 6500, actual_unit_id: units.g }]);
    expect(next.body.data.items[0]).toMatchObject({ qty: 6500, unit_cost: 0.022, unit_factor: 6500 });
    expect(await stockOf(meat)).toEqual({ stock_qty: 13500, cost_price: 0.020963 });
  });

  it('needs the weight, in a unit of weight, and never assumes one', async () => {
    const meat = await product({ name_ar: 'لحم غنم', kind: 'raw', sell_price: 0, base_unit_id: units.g, purchase_units: [{ unit_id: units.carton, weighed: true }] });
    const before = await stockOf(meat);
    expect(await problemOf([{ product_id: meat, qty: 1, unit_cost: 140, unit_id: units.carton }])).toMatchObject({
      code: 'INVALID_PURCHASE_LINE',
      details: { line: 1, field: 'actual_qty', reason: 'ACTUAL_QTY_REQUIRED' },
    });
    expect((await problemOf([{ product_id: meat, qty: 1, unit_cost: 140, unit_id: units.carton, actual_qty: 7, actual_unit_id: units.l }])).details).toMatchObject({
      field: 'actual_unit_id',
      reason: 'UNIT_INCOMPATIBLE',
    });
    expect((await problemOf([{ product_id: meat, qty: 1, unit_cost: 140, unit_id: units.carton, actual_qty: 0 }])).details).toMatchObject({ field: 'actual_qty' });
    expect(await stockOf(meat)).toEqual(before);
  });
});

describe('chicken by the kilo', () => {
  it('takes kilograms with decimals, and grams converted by themselves', async () => {
    const chicken = await product({ name_ar: 'دجاج', kind: 'raw', sell_price: 0, base_unit_id: units.kg, purchase_units: [{ unit_id: units.g }] });
    // 12.5 kg at 18 a kilo, in the base unit (no unit sent: as before units).
    const res = await buy([{ product_id: chicken, qty: 12.5, unit_cost: 18 }]);
    expect(res.body.data.items[0]).toMatchObject({ qty: 12.5, unit_cost: 18, unit_id: units.kg, unit_qty: 12.5, unit_factor: 1 });
    expect(await stockOf(chicken)).toEqual({ stock_qty: 12.5, cost_price: 18 });
    // 500 g at 0.02 a gram: 0.5 kg at 20 a kilo; (12.5 × 18 + 0.5 × 20) / 13 = 235 / 13 = 18.076923.
    const grams = await buy([{ product_id: chicken, qty: 500, unit_cost: 0.02, unit_id: units.g }]);
    expect(grams.body.data.items[0]).toMatchObject({ qty: 0.5, unit_cost: 20, unit_qty: 500, unit_factor: 0.001 });
    expect(await stockOf(chicken)).toEqual({ stock_qty: 13, cost_price: 18.076923 });
    // At most 3 decimals.
    expect((await problemOf([{ product_id: chicken, qty: 1.2345, unit_cost: 18 }])).details).toMatchObject({ field: 'qty', reason: 'TOO_MANY_DECIMALS' });
  });
});

describe('units a line refuses', () => {
  it('refuses a unit the product is not bought in, part of a carton, and a factor that would split a piece', async () => {
    const cans = await product({ name_ar: 'علب', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 24 }, { unit_id: units.box, factor: 2.5 }] });
    const before = await stockOf(cans);
    expect((await problemOf([{ product_id: cans, qty: 1, unit_cost: 5, unit_id: units.pack }])).details).toMatchObject({ field: 'unit_id', reason: 'UNIT_NOT_ALLOWED' });
    // The spec's incompatible unit: kilograms of a product counted in pieces.
    expect((await problemOf([{ product_id: cans, qty: 1, unit_cost: 5, unit_id: units.kg }])).details).toMatchObject({ field: 'unit_id', reason: 'UNIT_NOT_ALLOWED' });
    expect((await problemOf([{ product_id: cans, qty: 1.5, unit_cost: 5, unit_id: units.carton }])).details).toMatchObject({ field: 'qty', reason: 'NOT_INTEGER' });
    expect((await problemOf([{ product_id: cans, qty: 2.5, unit_cost: 5 }])).details).toMatchObject({ field: 'qty', reason: 'NOT_INTEGER' });
    // 1 box of 2.5 would be half a can; 2 boxes are 5.
    expect((await problemOf([{ product_id: cans, qty: 1, unit_cost: 5, unit_id: units.box }])).details).toMatchObject({ field: 'qty', reason: 'NOT_INTEGER' });
    expect(await stockOf(cans)).toEqual(before);
    expect((await buy([{ product_id: cans, qty: 2, unit_cost: 5, unit_id: units.box }])).body.data.items[0]).toMatchObject({ qty: 5, unit_cost: 2 });
    // The second line is the one named.
    expect((await problemOf([{ product_id: cans, qty: 1, unit_cost: 5 }, { product_id: cans, qty: 1, unit_cost: 5, unit_id: 99999 }])).details).toMatchObject({
      line: 2,
      field: 'unit_id',
      reason: 'UNIT_NOT_ALLOWED',
    });
  });

  it('keeps the old body: no unit is the base unit, at the price given', async () => {
    const tea = await product({ name_ar: 'شاي', base_unit_id: units.piece });
    const res = await request(t.app)
      .post('/api/purchases')
      .set(bearer(admin))
      .send({ supplier_id: supplierId, payment_status: 'paid', items: [{ product_id: tea, qty: 5, unit_cost: 3, tax_rate: 15 }] });
    expect(res.status).toBe(201);
    expect(res.body.purchase.items[0]).toMatchObject({ qty: 5, unit_cost: 3, unit_id: units.piece, unit_qty: 5, unit_factor: 1, unit_price: 3 });
    expect(await stockOf(tea)).toEqual({ stock_qty: 5, cost_price: 3 });
  });
});

describe('voiding a purchase bought in units', () => {
  it('takes its base quantity back out and its share out of the average', async () => {
    const water = await product({ name_ar: 'ماء كبير', base_unit_id: units.piece, purchase_units: [{ unit_id: units.carton, factor: 36 }] });
    // A carton at 36 (1 a piece), then one at 72 (2 a piece): (36 × 1 + 36 × 2) / 72 = 1.5.
    expect((await buy([{ product_id: water, qty: 1, unit_cost: 36, unit_id: units.carton }])).status).toBe(201);
    const dear = (await buy([{ product_id: water, qty: 1, unit_cost: 72, unit_id: units.carton }])).body.data;
    expect(await stockOf(water)).toEqual({ stock_qty: 72, cost_price: 1.5 });

    const res = await request(t.app).post(`/api/v1/purchases/${dear.id}/void`).set(bearer(admin)).send({ reason: 'سعر خاطئ' });
    expect(res.status).toBe(200);
    // (72 × 1.5 − 36 × 2) / 36 = 1
    expect(await stockOf(water)).toEqual({ stock_qty: 36, cost_price: 1 });
    expect((await movementsOf(water)).at(-1)).toEqual({ type: 'purchase_void', qty_delta: -36, balance_after: 36, unit_cost: 2 });
  });
});
